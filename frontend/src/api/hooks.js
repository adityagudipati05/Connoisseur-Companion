import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiDelete, apiGet, apiPatch, apiPost } from './client.js';

export const queryKeys = {
  health: ['health'],
  restaurants: (params) => ['restaurants', params],
  restaurantFacets: ['restaurants', 'facets'],
  restaurant: (id) => ['restaurant', String(id)],
  recipes: (params) => ['recipes', params],
  recipeCuisines: ['recipes', 'cuisines'],
  recipe: (id) => ['recipe', String(id)],
  indexStatus: ['index', 'status'],
  jobs: ['jobs'],
  job: (id) => ['job', id],
  agentModes: ['agent', 'modes'],
  favorites: ['favorites'],
  mcpInfo: ['mcp', 'info'],
  mcpResource: (uri) => ['mcp', 'resource', uri],
};

// ---- Meta ----
export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: () => apiGet('/api/health'),
    refetchInterval: 30_000,
    retry: 1,
  });
}

// ---- Restaurants ----
export function useRestaurants(params = {}) {
  return useQuery({
    queryKey: queryKeys.restaurants(params),
    queryFn: () => apiGet('/api/restaurants', params),
    placeholderData: (prev) => prev,
  });
}

export function useRestaurantFacets() {
  return useQuery({
    queryKey: queryKeys.restaurantFacets,
    queryFn: () => apiGet('/api/restaurants/facets'),
    staleTime: 30_000,
  });
}

export function useRestaurant(id, options = {}) {
  return useQuery({
    queryKey: queryKeys.restaurant(id),
    queryFn: () => apiGet(`/api/restaurants/${id}`),
    enabled: Boolean(id),
    ...options,
  });
}

export function useExtractRestaurant() {
  return useMutation({
    mutationFn: (paragraph) => apiPost('/api/restaurants/extract', { paragraph }),
  });
}

export function useCreateRestaurant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (draft) => apiPost('/api/restaurants', draft),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['restaurants'] });
      qc.invalidateQueries({ queryKey: queryKeys.health });
    },
  });
}

export function useUpdateRestaurant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }) => apiPatch(`/api/restaurants/${id}`, patch),
    onSuccess: (_, { id }) => {
      qc.invalidateQueries({ queryKey: ['restaurants'] });
      qc.invalidateQueries({ queryKey: queryKeys.restaurant(id) });
    },
  });
}

export function useDeleteRestaurant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => apiDelete(`/api/restaurants/${id}`),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ['restaurants'] });
      const previousLists = qc.getQueriesData({ queryKey: ['restaurants'] });
      for (const [key, data] of previousLists) {
        if (data && Array.isArray(data.items)) {
          qc.setQueryData(key, {
            ...data,
            items: data.items.filter((r) => r.id !== id),
            total: Math.max(0, (data.total ?? data.items.length) - 1),
          });
        }
      }
      return { previousLists };
    },
    onError: (_err, _id, context) => {
      if (context?.previousLists) {
        for (const [key, data] of context.previousLists) {
          qc.setQueryData(key, data);
        }
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['restaurants'] });
      qc.invalidateQueries({ queryKey: queryKeys.health });
    },
  });
}

// ---- Recipes ----
export function useRecipes(params = {}) {
  return useQuery({
    queryKey: queryKeys.recipes(params),
    queryFn: () => apiGet('/api/recipes', params),
    placeholderData: (prev) => prev,
  });
}

export function useRecipeCuisines() {
  return useQuery({
    queryKey: queryKeys.recipeCuisines,
    queryFn: () => apiGet('/api/recipes/cuisines'),
    staleTime: 30_000,
  });
}

export function useRecipe(id, options = {}) {
  return useQuery({
    queryKey: queryKeys.recipe(id),
    queryFn: () => apiGet(`/api/recipes/${id}`),
    enabled: Boolean(id),
    ...options,
  });
}

// ---- Search ----
export function useSearchArticles() {
  return useMutation({
    mutationFn: (payload) => apiPost('/api/search/articles', payload),
  });
}

export function useSearchImagesText() {
  return useMutation({
    mutationFn: (payload) => apiPost('/api/search/images', payload),
  });
}

export function useSearchImagesByRecipe() {
  return useMutation({
    mutationFn: (payload) => apiPost('/api/search/images/by-recipe', payload),
  });
}

export function useSearchImagesByUpload() {
  return useMutation({
    mutationFn: ({ file, k = 5, cuisine }) => {
      const form = new FormData();
      form.append('file', file);
      form.append('k', String(k));
      if (cuisine) form.append('cuisine', cuisine);
      return apiPost('/api/search/images/by-upload', form);
    },
  });
}

export function useSearchFusion() {
  return useMutation({
    mutationFn: (payload) => apiPost('/api/search/fusion', payload),
  });
}

// ---- Index & Pipelines ----
export function useIndexStatus() {
  return useQuery({
    queryKey: queryKeys.indexStatus,
    queryFn: () => apiGet('/api/index/status'),
  });
}

export function useJobs() {
  return useQuery({
    queryKey: queryKeys.jobs,
    queryFn: () => apiGet('/api/jobs'),
    refetchInterval: (query) => {
      const items = query.state.data?.items || [];
      const hasActive = items.some((j) => j.status === 'queued' || j.status === 'running');
      return hasActive ? 1000 : false;
    },
  });
}

export function useJob(jobId) {
  return useQuery({
    queryKey: queryKeys.job(jobId),
    queryFn: () => apiGet(`/api/jobs/${jobId}`),
    enabled: Boolean(jobId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (!status || status === 'queued' || status === 'running') {
        return 1000;
      }
      return false;
    },
  });
}

export function useStartIndexBuild() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiPost('/api/index/build'),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.jobs }),
  });
}

export function useStartFetchAssets() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (assets = ['images_zip']) => apiPost('/api/assets/fetch', { assets }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.jobs }),
  });
}

export function useStartExtractPipeline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload) => apiPost('/api/pipelines/restaurants/extract', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.jobs }),
  });
}

export function useStartCaptionRecipes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload) => apiPost('/api/pipelines/recipes/caption', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.jobs }),
  });
}

export function useStartCaptionReviews() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload) => apiPost('/api/pipelines/reviews/caption', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.jobs }),
  });
}

export function useCancelJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (jobId) => apiPost(`/api/jobs/${jobId}/cancel`),
    onSuccess: (_, jobId) => {
      qc.invalidateQueries({ queryKey: queryKeys.job(jobId) });
      qc.invalidateQueries({ queryKey: queryKeys.jobs });
    },
  });
}

// ---- Chat & Favourites ----
export function useAgentModes() {
  return useQuery({
    queryKey: queryKeys.agentModes,
    queryFn: () => apiGet('/api/agent/modes'),
    staleTime: 60_000,
  });
}

export function useDecideApproval() {
  return useMutation({
    mutationFn: ({ callId, approved }) =>
      apiPost(`/api/chat/approvals/${encodeURIComponent(callId)}`, { approved }),
  });
}

export function useFavorites() {
  return useQuery({
    queryKey: queryKeys.favorites,
    queryFn: () => apiGet('/api/favorites'),
  });
}

export function useDeleteFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => apiDelete(`/api/favorites/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.favorites });
    },
  });
}

// ---- MCP Inspector ----
export function useMcpInfo() {
  return useQuery({
    queryKey: queryKeys.mcpInfo,
    queryFn: () => apiGet('/api/mcp/info'),
  });
}

export function useMcpCallTool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, args }) =>
      apiPost(`/api/mcp/tools/${encodeURIComponent(name)}/call`, { arguments: args }),
    onSuccess: (_, { name }) => {
      if (name === 'save_favorite') {
        qc.invalidateQueries({ queryKey: queryKeys.favorites });
      }
    },
  });
}

export function useMcpReadResource(uri) {
  return useQuery({
    queryKey: queryKeys.mcpResource(uri),
    queryFn: () => apiGet('/api/mcp/resources/read', { uri }),
    enabled: Boolean(uri),
  });
}
