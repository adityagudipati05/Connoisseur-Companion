import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.jsx';
import { Chat } from './pages/Chat.jsx';
import { McpInspector } from './pages/McpInspector.jsx';
import { Pipelines } from './pages/Pipelines.jsx';
import { Recipes } from './pages/Recipes.jsx';
import { RestaurantDetail } from './pages/RestaurantDetail.jsx';
import { Restaurants } from './pages/Restaurants.jsx';
import { Search } from './pages/Search.jsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (failureCount, err) => {
        if (err?.status === 0 || err?.status >= 500 || err?.status === 404) return false;
        return failureCount < 1;
      },
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<Chat />} />
            <Route path="/restaurants" element={<Restaurants />} />
            <Route path="/restaurants/:id" element={<RestaurantDetail />} />
            <Route path="/search" element={<Search />} />
            <Route path="/recipes" element={<Recipes />} />
            <Route path="/pipelines" element={<Pipelines />} />
            <Route path="/mcp" element={<McpInspector />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
