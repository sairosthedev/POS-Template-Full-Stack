import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { api, isOffline } from '../services/api';
import { getProducts as getProductsFromDb, upsertProducts } from '../services/db';

// The whole catalogue is kept on the terminal so it can sell offline.
const LOCAL_LIMIT = 10000;

export const refreshProducts = createAsyncThunk(
  'products/refresh',
  async (_, { rejectWithValue }) => {
    try {
      const res = await api.get('/api/products');
      const list = Array.isArray(res.data) ? res.data : res.data?.data;
      if (!Array.isArray(list)) throw new Error('Unexpected product list from the server');
      await upsertProducts(list, { replace: true });
      const local = await getProductsFromDb({ limit: LOCAL_LIMIT });
      return { remoteCount: list.length, products: local };
    } catch (e) {
      // Expired sign-in is shown by the session banner, not as a product error.
      const warning = isOffline(e)
        ? 'Offline: selling from products saved on this terminal.'
        : e?.response?.status === 401
          ? null
          : e?.response?.data?.message || e?.message || 'Failed to load products';
      // fallback to local
      try {
        const local = await getProductsFromDb({ limit: LOCAL_LIMIT });
        return { remoteCount: 0, products: local, warning };
      } catch {
        return rejectWithValue(warning || 'Failed to load products');
      }
    }
  },
);

export const loadLocalProducts = createAsyncThunk('products/loadLocal', async () => {
  const products = await getProductsFromDb({ limit: LOCAL_LIMIT });
  return { products };
});

const productsSlice = createSlice({
  name: 'products',
  initialState: {
    items: [],
    status: 'idle',
    error: null,
    warning: null,
    lastRemoteCount: 0,
  },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(loadLocalProducts.fulfilled, (state, action) => {
        state.items = action.payload.products || [];
      })
      .addCase(refreshProducts.pending, (state) => {
        state.status = 'loading';
        state.error = null;
        state.warning = null;
      })
      .addCase(refreshProducts.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.items = action.payload.products || [];
        state.lastRemoteCount = action.payload.remoteCount || 0;
        state.warning = action.payload.warning || null;
      })
      .addCase(refreshProducts.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload || action.error?.message || 'Failed to load products';
      });
  },
});

export default productsSlice.reducer;

