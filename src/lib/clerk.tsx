import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  ClerkProvider,
  useAuth,
  useClerk,
  useUser,
} from '@clerk/clerk-react';

export interface ClerkProfile {
  id: string;
  email: string | null;
  fullName: string | null;
  imageUrl: string | null;
}

export interface ClerkBridgeState {
  configured: boolean;
  ready: boolean;
  isSignedIn: boolean;
  user: ClerkProfile | null;
  verifiedByServer: boolean;
  signIn: () => void;
  signOut: () => Promise<void>;
}

const DEFAULT_BRIDGE: ClerkBridgeState = {
  configured: false,
  ready: true,
  isSignedIn: false,
  user: null,
  verifiedByServer: false,
  signIn: () => {},
  signOut: async () => {},
};

const ClerkBridgeContext = createContext<ClerkBridgeState>(DEFAULT_BRIDGE);

export function useClerkBridge(): ClerkBridgeState {
  return useContext(ClerkBridgeContext);
}

const ClerkSessionSync: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const [verifiedByServer, setVerifiedByServer] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!isLoaded || !isSignedIn) {
      setVerifiedByServer(false);
      return;
    }

    (async () => {
      try {
        const token = await getToken();
        if (!token || cancelled) return;
        const res = await fetch('/api/clerk/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!cancelled) {
          setVerifiedByServer(res.ok);
        }
      } catch {
        if (!cancelled) {
          setVerifiedByServer(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, getToken]);

  const signIn = useCallback(() => {
    clerk.openSignIn();
  }, [clerk]);

  const signOut = useCallback(async () => {
    await clerk.signOut();
    setVerifiedByServer(false);
  }, [clerk]);

  const profile: ClerkProfile | null = useMemo(() => {
    if (!isSignedIn || !user) return null;
    return {
      id: user.id,
      email: user.primaryEmailAddress?.emailAddress ?? null,
      fullName: user.fullName || user.username || null,
      imageUrl: user.imageUrl || null,
    };
  }, [isSignedIn, user]);

  const value: ClerkBridgeState = useMemo(
    () => ({
      configured: true,
      ready: isLoaded,
      isSignedIn: Boolean(isSignedIn),
      user: profile,
      verifiedByServer,
      signIn,
      signOut,
    }),
    [isLoaded, isSignedIn, profile, verifiedByServer, signIn, signOut]
  );

  return (
    <ClerkBridgeContext.Provider value={value}>
      {children}
    </ClerkBridgeContext.Provider>
  );
};

export const ClerkRootProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [publishableKey, setPublishableKey] = useState<string | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/clerk/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { configured?: boolean; publishableKey?: string | null } | null) => {
        if (cancelled) return;
        if (data?.configured && typeof data.publishableKey === 'string' && data.publishableKey) {
          setPublishableKey(data.publishableKey);
        }
        setConfigLoaded(true);
      })
      .catch(() => {
        if (!cancelled) {
          setConfigLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!configLoaded || !publishableKey) {
    return (
      <ClerkBridgeContext.Provider
        value={{
          ...DEFAULT_BRIDGE,
          ready: configLoaded,
        }}
      >
        {children}
      </ClerkBridgeContext.Provider>
    );
  }

  return (
    <ClerkProvider publishableKey={publishableKey}>
      <ClerkSessionSync>{children}</ClerkSessionSync>
    </ClerkProvider>
  );
};
