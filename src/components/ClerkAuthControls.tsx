import { useEffect, useRef } from 'react';
import {
  Show,
  SignInButton,
  SignUpButton,
  UserButton,
  useAuth,
  useClerk,
  useUser,
} from '@clerk/react';
import { LogOut } from 'lucide-react';
import type { ClientAccount } from '../types';

interface ClerkSessionBridgeProps {
  onAccountSynced: (account: ClientAccount) => void;
  onSignedOut: () => void;
}

export function ClerkSessionBridge({
  onAccountSynced,
  onSignedOut,
}: ClerkSessionBridgeProps) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const syncedUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isLoaded) return;

    if (!isSignedIn || !user) {
      if (syncedUserIdRef.current !== null) {
        syncedUserIdRef.current = null;
        onSignedOut();
      }
      return;
    }

    if (syncedUserIdRef.current === user.id) return;
    let cancelled = false;

    const syncWithPythonBackend = async () => {
      try {
        const token = await getToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const primaryEmail =
          user.primaryEmailAddress?.emailAddress ||
          user.emailAddresses[0]?.emailAddress ||
          '';
        const primaryPhone = user.primaryPhoneNumber?.phoneNumber || '';

        const res = await fetch('/api/auth/clerk-sync', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({
            name: user.fullName || user.firstName || primaryEmail.split('@')[0] || 'Client',
            email: primaryEmail,
            phone: primaryPhone,
          }),
        });

        if (!cancelled && res.ok) {
          const payload = (await res.json()) as {
            ok?: boolean;
            account?: ClientAccount;
          };
          if (payload.ok && payload.account) {
            syncedUserIdRef.current = user.id;
            onAccountSynced(payload.account);
          }
        }
      } catch {
        // Non-fatal: Clerk UI session remains active even if backend sync is temporarily unavailable
      }
    };

    void syncWithPythonBackend();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, user, getToken, onAccountSynced, onSignedOut]);

  return null;
}

export function ClerkHeaderAuthControls() {
  return (
    <div className="flex items-center gap-2 shrink-0">
      <Show when="signed-out">
        <SignInButton mode="modal">
          <button
            type="button"
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            Sign In
          </button>
        </SignInButton>
        <SignUpButton mode="modal">
          <button
            type="button"
            className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap"
          >
            Sign Up
          </button>
        </SignUpButton>
      </Show>
      <Show when="signed-in">
        <UserButton />
      </Show>
    </div>
  );
}

interface ClerkAwareSignOutButtonProps {
  onSignOutLocal: () => void | Promise<void>;
}

export function ClerkAwareSignOutButton({ onSignOutLocal }: ClerkAwareSignOutButtonProps) {
  const { isSignedIn } = useAuth();
  const { signOut } = useClerk();

  return (
    <button
      type="button"
      onClick={async () => {
        if (isSignedIn) {
          await signOut();
        }
        await onSignOutLocal();
      }}
      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
    >
      <LogOut className="w-3.5 h-3.5" />
      Sign Out
    </button>
  );
}
