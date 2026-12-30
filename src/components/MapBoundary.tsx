import { Component, type ReactNode } from 'react';

/** The map is optional: if Google's script throws, drop the map instead of blanking the whole app. */
export class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
