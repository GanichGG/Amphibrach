import { Component, type ReactNode } from 'react'

/** A render error shows a recovery screen instead of a blank window; the project is already saved */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) { return { error } }

  componentDidCatch(error: Error) { console.error(error) }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="crash">
        <div className="crash-box">
          <div className="section-title">Something went wrong</div>
          <div className="meta">Your project is saved. Reload to continue where you left off</div>
          <pre>{this.state.error.message}</pre>
          <button className="button-primary" onClick={() => location.reload()}>Reload</button>
        </div>
      </div>
    )
  }
}
