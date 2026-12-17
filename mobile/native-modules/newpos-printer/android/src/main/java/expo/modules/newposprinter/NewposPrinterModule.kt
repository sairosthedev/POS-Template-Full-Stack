package expo.modules.newposprinter

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.lang.reflect.InvocationHandler
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Proxy
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.ceil

class PrintOptions : Record {
  /** Characters per line the text was laid out for; the font is sized so they fill the paper width. */
  @Field val columns: Int = 32

  /** Blank dot lines fed after printing so the receipt clears the tear bar (SDK max 960). */
  @Field val feedSteps: Int = 120
}

/**
 * Prints on the built-in thermal printer of NEWPOS terminals (e.g. NEW9220).
 *
 * The NEWPOS SDK is preinstalled on these devices as the shared library "com.pos.device"
 * (/system/jar/PlatformSdk.jar) and is pulled into the app's class loader by the optional
 * <uses-library> in this module's manifest. It is called through reflection, so the app builds
 * without the vendor jar and still runs on devices that don't have it.
 */
class NewposPrinterModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var sdkInitAttempted = false

  override fun definition() = ModuleDefinition {
    Name("NewposPrinter")

    Function("isAvailable") {
      findClass(PRINTER) != null
    }

    AsyncFunction("getStatus") {
      ensureSdk()
      val code = statusOf(printerInstance())
      mapOf("code" to code, "message" to statusMessage(code))
    }

    AsyncFunction("printLines") { lines: List<String>, options: PrintOptions?, promise: Promise ->
      printLines(lines, options ?: PrintOptions(), promise)
    }
  }

  private fun printLines(lines: List<String>, options: PrintOptions, promise: Promise) {
    val settled = AtomicBoolean(false)
    fun fail(code: String, message: String, cause: Throwable? = null) {
      if (settled.compareAndSet(false, true)) promise.reject(code, message, cause)
    }

    val printerClass = findClass(PRINTER)
      ?: return fail("ERR_NO_PRINTER", "This device has no NEWPOS printer.")

    try {
      ensureSdk()
      val printer = printerInstance()

      val status = statusOf(printer)
      if (status != PRINTER_OK) return fail("ERR_PRINTER_STATUS", statusMessage(status))

      val width = (printerClass.getMethod("getWidth").invoke(printer) as? Int)
        ?.takeIf { it > 0 } ?: DEFAULT_WIDTH_DOTS
      val bitmap = renderLines(lines, width, options.columns)

      val taskClass = Class.forName(PRINT_TASK)
      val task = taskClass.getDeclaredConstructor().newInstance()
      taskClass.getMethod("setPrintBitmap", Bitmap::class.java).invoke(task, bitmap)
      if (options.feedSteps > 0) {
        taskClass.getMethod("addFeedPaper", Int::class.javaPrimitiveType)
          .invoke(task, options.feedSteps.coerceAtMost(MAX_FEED_STEPS))
      }

      // The SDK reports the result on the main thread through PrinterCallback.onResult(int, PrintTask).
      val callbackClass = Class.forName(PRINTER_CALLBACK)
      val callback = proxyFor(callbackClass, "onResult") { args ->
        val code = args?.getOrNull(0) as? Int ?: UNKNOWN_RESULT
        if (code == PRINTER_OK) {
          if (settled.compareAndSet(false, true)) promise.resolve(null)
        } else {
          fail("ERR_PRINT_FAILED", statusMessage(code))
        }
      }

      printerClass.getMethod("startPrint", taskClass, callbackClass).invoke(printer, task, callback)
      mainHandler.postDelayed(
        { fail("ERR_PRINT_TIMEOUT", "The printer did not respond.") },
        PRINT_TIMEOUT_MS
      )
    } catch (e: Throwable) {
      val cause = (e as? InvocationTargetException)?.targetException ?: e
      Log.e(TAG, "Printing failed", cause)
      fail("ERR_PRINT_FAILED", cause.message ?: cause.toString(), cause)
    }
  }

  /**
   * Connects the SDK once. If it doesn't finish in time, printing still works: the SDK's
   * PrinterManager falls back to the "pos.printer.service" system service directly.
   */
  @Synchronized
  private fun ensureSdk() {
    if (sdkInitAttempted) return
    sdkInitAttempted = true

    val context = appContext.reactContext?.applicationContext ?: return
    val sdkClass = findClass(SDK_MANAGER) ?: return
    val callbackClass = findClass(SDK_CALLBACK) ?: return

    val done = CountDownLatch(1)
    val callback = proxyFor(callbackClass, "onFinish") { done.countDown() }
    mainHandler.post {
      try {
        sdkClass.getMethod("init", Context::class.java, callbackClass).invoke(null, context, callback)
      } catch (e: Throwable) {
        Log.w(TAG, "SDKManager.init failed; using the printer service directly", e)
        done.countDown()
      }
    }
    if (!done.await(SDK_INIT_TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
      Log.w(TAG, "SDKManager.init did not finish within ${SDK_INIT_TIMEOUT_MS}ms")
    }
  }

  /** Draws the lines in a bold monospace font sized so [columns] characters span [width] dots. */
  private fun renderLines(lines: List<String>, width: Int, columns: Int): Bitmap {
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.BLACK
      typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
      textSize = BASE_TEXT_SIZE
    }
    val cols = columns.coerceIn(8, 64)
    paint.textSize = BASE_TEXT_SIZE * width / paint.measureText("0".repeat(cols))

    val metrics = paint.fontMetrics
    val lineHeight = ceil(metrics.descent - metrics.ascent + LINE_GAP_PX).toInt()
    val bitmap = Bitmap.createBitmap(width, lineHeight * lines.size.coerceAtLeast(1), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.drawColor(Color.WHITE)
    lines.forEachIndexed { index, line ->
      canvas.drawText(line, 0f, index * lineHeight - metrics.ascent, paint)
    }
    return bitmap
  }

  private fun printerInstance(): Any =
    Class.forName(PRINTER).getMethod("getInstance").invoke(null)
      ?: throw IllegalStateException("Printer.getInstance() returned null")

  private fun statusOf(printer: Any): Int =
    printer.javaClass.getMethod("getStatus").invoke(printer) as Int

  private fun findClass(name: String): Class<*>? =
    try {
      Class.forName(name)
    } catch (_: ClassNotFoundException) {
      null
    }

  /** Implements a single-method SDK callback interface. */
  private fun proxyFor(iface: Class<*>, methodName: String, onCall: (Array<out Any?>?) -> Unit): Any =
    Proxy.newProxyInstance(iface.classLoader, arrayOf(iface), InvocationHandler { proxy, method, args ->
      when (method.name) {
        methodName -> {
          onCall(args)
          null
        }
        "hashCode" -> System.identityHashCode(proxy)
        "equals" -> proxy === args?.getOrNull(0)
        "toString" -> "${iface.simpleName}Proxy"
        else -> null
      }
    })

  private fun statusMessage(code: Int): String = when (code) {
    PRINTER_OK -> "OK"
    -1 -> "The printer is busy."
    -2 -> "The printer is too hot. Wait a moment and try again."
    -3 -> "The printer is out of paper."
    -4 -> "The battery is too low to print. Charge the terminal."
    -5 -> "The printer is feeding paper."
    -6 -> "The printer is already printing."
    -7 -> "The printer is force-feeding paper."
    -8 -> "The printer is powering on. Try again in a moment."
    else -> "Printer error (code $code)."
  }

  companion object {
    private const val TAG = "NewposPrinter"

    private const val SDK_MANAGER = "com.pos.device.SDKManager"
    private const val SDK_CALLBACK = "com.pos.device.SDKManagerCallback"
    private const val PRINTER = "com.pos.device.printer.Printer"
    private const val PRINT_TASK = "com.pos.device.printer.PrintTask"
    private const val PRINTER_CALLBACK = "com.pos.device.printer.PrinterCallback"

    private const val PRINTER_OK = 0
    private const val UNKNOWN_RESULT = -999
    private const val DEFAULT_WIDTH_DOTS = 384
    private const val MAX_FEED_STEPS = 960
    private const val BASE_TEXT_SIZE = 24f
    private const val LINE_GAP_PX = 4f
    private const val SDK_INIT_TIMEOUT_MS = 3000L
    private const val PRINT_TIMEOUT_MS = 30000L
  }
}
