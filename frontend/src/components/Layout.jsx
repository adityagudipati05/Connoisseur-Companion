import {
  Activity,
  BookOpen,
  Compass,
  MessageSquare,
  Search,
  Terminal,
  UtensilsCrossed,
} from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import { useHealth } from '../api/hooks.js';
import { Badge } from './Badge.jsx';

const NAV_ITEMS = [
  { to: '/', label: 'Chat', icon: MessageSquare, end: true },
  { to: '/restaurants', label: 'Restaurants', icon: UtensilsCrossed },
  { to: '/search', label: 'Search', icon: Search },
  { to: '/recipes', label: 'Recipes', icon: BookOpen },
  { to: '/pipelines', label: 'Pipelines', icon: Activity },
  { to: '/mcp', label: 'MCP Inspector', icon: Terminal },
];

function getPageTitle(pathname) {
  if (pathname === '/') return 'Agent Chat';
  if (pathname.startsWith('/restaurants/')) return 'Restaurant Details';
  if (pathname.startsWith('/restaurants')) return 'Restaurants';
  if (pathname.startsWith('/search')) return 'Search Lab';
  if (pathname.startsWith('/recipes')) return 'Recipes';
  if (pathname.startsWith('/pipelines')) return 'Pipelines';
  if (pathname.startsWith('/mcp')) return 'MCP Inspector';
  return 'Connoisseur Companion';
}

export function Layout({ children }) {
  const { pathname } = useLocation();
  const { data: health, isError: healthError } = useHealth();

  const isDemo = Boolean(health?.llm?.demo_mode || health?.embedder?.demo_mode);

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Compass size={16} />
          </span>
          <span>Connoisseur</span>
        </div>

        <nav className="nav-list" aria-label="Main navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="main-column">
        <header className="top-header">
          <h1 className="header-title">{getPageTitle(pathname)}</h1>

          <div className="health-strip" aria-label="System health">
            {healthError ? (
              <Badge variant="danger">Backend unreachable</Badge>
            ) : health ? (
              <>
                {isDemo ? (
                  <Badge
                    variant="warn"
                    title="Demo mode: backend uses mock LLM and/or hash embeddings so everything runs without API keys. Responses are deterministic/canned."
                  >
                    Demo mode
                  </Badge>
                ) : null}
                <Badge
                  variant={health.llm?.configured ? 'ok' : 'danger'}
                  title={`LLM provider: ${health.llm?.provider}`}
                >
                  LLM: {health.llm?.provider || 'unknown'}
                </Badge>
                <Badge title={`Embedder mode: ${health.embedder?.mode}`}>
                  Embedder: {health.embedder?.mode || 'unknown'}
                </Badge>
                <Badge
                  variant={health.index?.built ? 'ok' : 'neutral'}
                  title={
                    health.index?.built
                      ? `${health.index.articles} articles, ${health.index.images} images indexed`
                      : 'Search index has not been built yet'
                  }
                >
                  {health.index?.built
                    ? `Index: ${health.index.articles}a / ${health.index.images}i`
                    : 'Index: not built'}
                </Badge>
                <Badge
                  variant={health.mcp?.connected ? 'ok' : 'danger'}
                  title={
                    health.mcp?.connected
                      ? `${health.mcp.tools?.length || 0} MCP tools available`
                      : 'MCP server disconnected'
                  }
                >
                  {health.mcp?.connected
                    ? `MCP: ${health.mcp.tools?.length || 0} tools`
                    : 'MCP: offline'}
                </Badge>
              </>
            ) : (
              <Badge>Checking backend…</Badge>
            )}
          </div>
        </header>

        <main id="main-content" className="main-content">
          {children}
        </main>
      </div>
    </div>
  );
}
