import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';

import { getFirebaseDb } from './firebase';
import type { FirebaseUserSummary } from './firebaseAuth';
import type { HistoryItem } from '../types';

const MAX_CLOUD_HISTORY = 50;

export async function upsertUserProfile(user: FirebaseUserSummary): Promise<void> {
  try {
    const db = getFirebaseDb();
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        lastSeenAt: Date.now(),
        plan: 'free',
      },
      { merge: true },
    );
  } catch {
    // Offline or Firestore unavailable; never block app flows.
  }
}

export async function saveHistoryToFirestore(
  uid: string,
  item: HistoryItem,
): Promise<void> {
  try {
    const db = getFirebaseDb();
    await setDoc(doc(db, 'users', uid, 'history', item.id), {
      id: item.id,
      sourceName: item.sourceName,
      outputName: item.outputName,
      outputUri: item.outputUri,
      tool: item.tool,
      mode: item.mode,
      size: item.size,
      createdAt: item.createdAt,
      status: item.status,
    });
  } catch {
    // Offline/quota-safe fallback: local AsyncStorage remains source of truth.
  }
}

export async function loadHistoryFromFirestore(uid: string): Promise<HistoryItem[]> {
  try {
    const db = getFirebaseDb();
    const q = query(
      collection(db, 'users', uid, 'history'),
      orderBy('createdAt', 'desc'),
      limit(MAX_CLOUD_HISTORY),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as HistoryItem);
  } catch {
    return [];
  }
}

export async function renameHistoryInFirestore(
  uid: string,
  id: string,
  newName: string,
  newUri?: string,
): Promise<void> {
  try {
    const db = getFirebaseDb();
    const patch: Record<string, string> = { outputName: newName };
    if (newUri) patch.outputUri = newUri;
    await updateDoc(doc(db, 'users', uid, 'history', id), patch);
  } catch {
    // Ignore sync errors when offline.
  }
}

export async function deleteHistoryFromFirestore(uid: string, id: string): Promise<void> {
  try {
    const db = getFirebaseDb();
    await deleteDoc(doc(db, 'users', uid, 'history', id));
  } catch {
    // Ignore sync errors when offline.
  }
}

export async function clearHistoryInFirestore(uid: string): Promise<void> {
  try {
    const db = getFirebaseDb();
    while (true) {
      const q = query(collection(db, 'users', uid, 'history'), limit(MAX_CLOUD_HISTORY));
      const snap = await getDocs(q);
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      if (snap.size < MAX_CLOUD_HISTORY) break;
    }
  } catch {
    // Ignore sync errors when offline.
  }
}

/**
 * Delete all Firestore data belonging to a user (history subcollection + profile doc).
 * Must be called while the user is still authenticated (per firestore.rules).
 */
export async function deleteAllUserDataInFirestore(uid: string): Promise<void> {
  const db = getFirebaseDb();
  while (true) {
    const q = query(collection(db, 'users', uid, 'history'), limit(MAX_CLOUD_HISTORY));
    const snap = await getDocs(q);
    if (snap.empty) break;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    if (snap.size < MAX_CLOUD_HISTORY) break;
  }
  await deleteDoc(doc(db, 'users', uid));
}
