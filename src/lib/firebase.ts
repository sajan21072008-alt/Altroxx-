import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export type SubscriptionPlanId =
  | 'altro-max'
  | 'altroxx-speed'
  | 'alt-bypass'
  | 'altroxx-unlimited';

export interface SubscriptionPlan {
  id: SubscriptionPlanId;
  name: 'Altro Max' | 'Altroxx speed' | 'Alt bypass' | 'Altroxx Unlimited';
  priceUsd: 5 | 40 | 80 | 799;
  appLimit: 1 | 10 | 100 | -1;
  summary: string;
}

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'altro-max',
    name: 'Altro Max',
    priceUsd: 5,
    appLimit: 1,
    summary: 'Single-app workspace access with standard agent execution.',
  },
  {
    id: 'altroxx-speed',
    name: 'Altroxx speed',
    priceUsd: 40,
    appLimit: 10,
    summary: 'Multi-app capacity with faster streaming throughput across projects.',
  },
  {
    id: 'alt-bypass',
    name: 'Alt bypass',
    priceUsd: 80,
    appLimit: 100,
    summary: 'High-volume deployment allowance built for up to 100 apps.',
  },
  {
    id: 'altroxx-unlimited',
    name: 'Altroxx Unlimited',
    priceUsd: 799,
    appLimit: -1,
    summary: 'Unrestricted workspace capacity with unlimited apps and 20% big-plan value.',
  },
];

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export function subscribeToAuth(
  callback: (user: User | null) => void
): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export function subscribeToUserSubscription(
  uid: string,
  onPlan: (planId: SubscriptionPlanId | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `subscriptions/${uid}`;
  const ref = doc(db, 'subscriptions', uid);
  return onSnapshot(
    ref,
    (snapshot) => {
      if (!snapshot.exists()) {
        onPlan(null);
        return;
      }
      const data = snapshot.data() as { planId?: SubscriptionPlanId };
      onPlan(data.planId ?? null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveSubscriptionPlan(
  uid: string,
  plan: SubscriptionPlan
): Promise<void> {
  const path = `subscriptions/${uid}`;
  const ref = doc(db, 'subscriptions', uid);

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (exists) {
    try {
      await updateDoc(ref, {
        planId: plan.id,
        planName: plan.name,
        priceUsd: plan.priceUsd,
        appLimit: plan.appLimit,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  } else {
    try {
      await setDoc(ref, {
        uid,
        planId: plan.id,
        planName: plan.name,
        priceUsd: plan.priceUsd,
        appLimit: plan.appLimit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
}
