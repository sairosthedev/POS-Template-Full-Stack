import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { runSyncOnce } from '../services/sync';
import { getSyncCounts } from '../services/db';
import { refreshProducts } from './productsSlice';

export const syncNow = createAsyncThunk(
  'sync/now',
  async (_, { rejectWithValue, dispatch }) => {
    try {
      const result = await runSyncOnce();
      if (result?.processed > 0) {
        dispatch(refreshProducts());
      }
      return result;
    } catch (e) {
      const msg = e?.response?.data?.message || e?.message || 'Sync failed';
      return rejectWithValue(msg);
    }
  },
  {
    // Sync runs on a timer, on reconnect and after every sale; one at a time is
    // enough, and nothing can upload without a sign-in.
    condition: (_, { getState }) => {
      const s = getState();
      return Boolean(s.auth.token) && s.sync.status !== 'loading';
    },
  },
);

// Cheap local count, for the "waiting to upload" line right after a sale.
export const refreshSyncCounts = createAsyncThunk('sync/counts', () => getSyncCounts());

const syncSlice = createSlice({
  name: 'sync',
  initialState: { status: 'idle', error: null, lastProcessed: 0, pending: 0, rejected: 0 },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(syncNow.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(syncNow.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.lastProcessed = action.payload?.processed ?? 0;
        state.pending = action.payload?.pending ?? state.pending;
        state.rejected = action.payload?.rejected ?? state.rejected;
      })
      .addCase(syncNow.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload || action.error?.message || 'Sync failed';
      })
      .addCase(refreshSyncCounts.fulfilled, (state, action) => {
        state.pending = action.payload?.pending ?? 0;
        state.rejected = action.payload?.rejected ?? 0;
      });
  },
});

export default syncSlice.reducer;
