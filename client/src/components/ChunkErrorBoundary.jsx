import { Component } from "react";

// Lazy route chunks can fail to load - a stale chunk after a redeploy, or in
// dev when Vite re-optimizes deps mid-session. Without a boundary, Suspense
// re-throws the rejection and React unmounts the whole tree to a blank page
// that only a manual refresh recovers. This boundary catches that specific
// failure and reloads once (guarded so it can never loop).
const RELOAD_FLAG = "chunk_reload_attempted";

const isChunkLoadError = (error) => {
  const msg = `${error?.name || ""} ${error?.message || ""}`;
  return (
    /ChunkLoadError/i.test(msg) ||
    /Loading (CSS )?chunk/i.test(msg) ||
    /dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg)
  );
};

class ChunkErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError(error) {
    return { failed: true, isChunk: isChunkLoadError(error) };
  }

  componentDidCatch(error) {
    if (isChunkLoadError(error) && !sessionStorage.getItem(RELOAD_FLAG)) {
      // First failure: force a fresh fetch of the missing chunk.
      sessionStorage.setItem(RELOAD_FLAG, "1");
      window.location.reload();
    }
  }

  componentDidMount() {
    // A successful mount means chunks are healthy again; clear the guard.
    sessionStorage.removeItem(RELOAD_FLAG);
  }

  handleRetry = () => {
    sessionStorage.removeItem(RELOAD_FLAG);
    window.location.reload();
  };

  render() {
    if (!this.state.failed) return this.props.children;

    // Chunk error with the reload already attempted, or a non-chunk render
    // error: show a recoverable message instead of a blank screen.
    return (
      <div className="min-h-screen flex items-center justify-center px-6 bg-white">
        <div className="text-center max-w-sm">
          <h1 className="text-xl font-semibold text-gray-900 mb-2">
            Something went wrong loading this page
          </h1>
          <p className="text-gray-500 text-sm mb-6">
            This is usually a temporary network hiccup. Reloading normally fixes it.
          </p>
          <button
            onClick={this.handleRetry}
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-6 py-2.5 rounded-full transition-colors cursor-pointer"
          >
            Reload page
          </button>
        </div>
      </div>
    );
  }
}

export default ChunkErrorBoundary;
