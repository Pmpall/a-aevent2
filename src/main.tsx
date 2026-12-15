import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ClerkProvider } from '@clerk/react';
import App from './App.tsx';
import './index.css';

const RAW_CLERK_KEY = String(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '').trim();
const IS_VALID_CLERK_KEY = /^pk_(test|live)_[A-Za-z0-9_=-]{10,}$/.test(RAW_CLERK_KEY);

class ClerkSafeBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.warn('ClerkProvider fallback activated:', error.message);
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {IS_VALID_CLERK_KEY ? (
      <ClerkSafeBoundary fallback={<App clerkEnabled={false} clerkKeyInvalid={true} />}>
        <ClerkProvider publishableKey={RAW_CLERK_KEY} afterSignOutUrl="/">
          <App clerkEnabled={true} clerkKeyInvalid={false} />
        </ClerkProvider>
      </ClerkSafeBoundary>
    ) : (
      <App clerkEnabled={false} clerkKeyInvalid={Boolean(RAW_CLERK_KEY)} />
    )}
  </StrictMode>
);
