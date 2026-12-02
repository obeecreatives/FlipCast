import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { CanvasElement, MAX_ELEMENTS_PER_PAGE } from '../types/whiteboard';
import { roundCoord } from './strokeSmoothing';

const app = initializeApp(firebaseConfig);

// CRITICAL: Connect to the provisioned named Firestore database ID
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export function isPermissionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions');
}

export function isQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.toLowerCase().includes('quota exceeded');
}

export async function signInAnonymousSession() {
  return signInAnonymously(auth);
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithGoogleRedirect() {
  return signInWithRedirect(auth, googleProvider);
}

export async function signOutGoogle() {
  return signOut(auth);
}

/**
 * Volumetric & structural sanitization strictly synchronized with firebase-blueprint.json:
 * - Caps elements array at MAX_ELEMENTS_PER_PAGE (400)
 * - Rounds coordinates to integers to keep Firestore document payload lightweight
 * - Caps text length & point density
 */
export function sanitizeElementsForFirestore(elements: CanvasElement[]): Record<string, unknown>[] {
  return elements.slice(-MAX_ELEMENTS_PER_PAGE).map((el) => {
    if (el.type === 'pen' || el.type === 'highlighter') {
      // Downsample very long strokes slightly if > 1600 numbers (800 pts) to keep doc compact
      let pts = el.points;
      if (pts.length > 1600) {
        const step = Math.ceil(pts.length / 1600) * 2;
        const sampled: number[] = [];
        for (let i = 0; i < pts.length; i += step) {
          sampled.push(roundCoord(pts[i]), roundCoord(pts[i + 1] ?? pts[pts.length - 1]));
        }
        if (pts.length >= 2) {
          sampled.push(roundCoord(pts[pts.length - 2]), roundCoord(pts[pts.length - 1]));
        }
        pts = sampled;
      } else {
        pts = pts.map((n) => roundCoord(n));
      }
      return {
        id: el.id.slice(0, 64),
        type: el.type,
        color: el.color.slice(0, 16),
        size: Math.round(el.size),
        opacity: Number(el.opacity.toFixed(2)),
        points: pts,
      };
    }
    if (el.type === 'text') {
      return {
        id: el.id.slice(0, 64),
        type: 'text',
        color: el.color.slice(0, 16),
        size: Math.round(el.size),
        opacity: Number(el.opacity.toFixed(2)),
        x: Math.round(el.x),
        y: Math.round(el.y),
        text: el.text.slice(0, 1000),
        fontSize: Math.round(el.fontSize),
      };
    }
    if (el.type === 'sticky') {
      return {
        id: el.id.slice(0, 64),
        type: 'sticky',
        color: el.color.slice(0, 16),
        bgColor: el.bgColor.slice(0, 16),
        size: Math.round(el.size),
        opacity: Number(el.opacity.toFixed(2)),
        x: Math.round(el.x),
        y: Math.round(el.y),
        width: Math.max(120, Math.min(480, Math.round(el.width))),
        height: Math.max(100, Math.min(420, Math.round(el.height))),
        text: el.text.slice(0, 600),
        fontSize: Math.round(el.fontSize),
      };
    }
    if (
      el.type === 'line' ||
      el.type === 'arrow' ||
      el.type === 'rect' ||
      el.type === 'ellipse' ||
      el.type === 'triangle'
    ) {
      return {
        id: el.id.slice(0, 64),
        type: el.type,
        color: el.color.slice(0, 16),
        size: Math.round(el.size),
        opacity: Number(el.opacity.toFixed(2)),
        x1: roundCoord(el.x1),
        y1: roundCoord(el.y1),
        x2: roundCoord(el.x2),
        y2: roundCoord(el.y2),
        ...(typeof el.x3 === 'number' && typeof el.y3 === 'number'
          ? { x3: roundCoord(el.x3), y3: roundCoord(el.y3) }
          : {}),
        ...(el.isHighlight ? { isHighlight: true } : {}),
      };
    }
    if (el.type === 'image') {
      return {
        id: el.id.slice(0, 64),
        type: 'image',
        color: el.color.slice(0, 16),
        size: Math.round(el.size),
        opacity: Number(el.opacity.toFixed(2)),
        x: Math.round(el.x),
        y: Math.round(el.y),
        width: Math.max(40, Math.min(2000, Math.round(el.width))),
        height: Math.max(40, Math.min(2000, Math.round(el.height))),
        naturalWidth: Math.max(1, Math.round(el.naturalWidth)),
        naturalHeight: Math.max(1, Math.round(el.naturalHeight)),
        src: el.src.length <= 240_000 ? el.src : '',
      };
    }
    if (el.type === 'mindmap') {
      let remainingNodes = 80;
      const sanitizeNode = (
        node: {
          id: string;
          text: string;
          collapsed?: boolean;
          offsetX?: number;
          offsetY?: number;
          children?: unknown[];
        },
        depth: number
      ): Record<string, unknown> => {
        remainingNodes -= 1;
        const out: Record<string, unknown> = {
          id: String(node.id || 'mn').slice(0, 48),
          text: String(node.text || 'Topik').slice(0, 140),
        };
        if (node.collapsed) {
          out.collapsed = true;
        }
        if (typeof node.offsetX === 'number' && Number.isFinite(node.offsetX) && node.offsetX !== 0) {
          out.offsetX = Math.max(-20000, Math.min(20000, Math.round(node.offsetX)));
        }
        if (typeof node.offsetY === 'number' && Number.isFinite(node.offsetY) && node.offsetY !== 0) {
          out.offsetY = Math.max(-20000, Math.min(20000, Math.round(node.offsetY)));
        }
        if (Array.isArray(node.children) && node.children.length > 0 && depth < 6 && remainingNodes > 0) {
          const cleanChildren: Record<string, unknown>[] = [];
          for (const ch of node.children) {
            if (remainingNodes <= 0) break;
            if (ch && typeof ch === 'object') {
              cleanChildren.push(
                sanitizeNode(
                  ch as {
                    id: string;
                    text: string;
                    collapsed?: boolean;
                    offsetX?: number;
                    offsetY?: number;
                    children?: unknown[];
                  },
                  depth + 1
                )
              );
            }
          }
          if (cleanChildren.length > 0) {
            out.children = cleanChildren;
          }
        }
        return out;
      };
      return {
        id: el.id.slice(0, 64),
        type: 'mindmap',
        color: el.color.slice(0, 16),
        size: Math.round(el.size),
        opacity: Number(el.opacity.toFixed(2)),
        x: Math.round(el.x),
        y: Math.round(el.y),
        root: sanitizeNode(el.root, 0),
      };
    }
    if (el.type === 'laser') {
      const pts = el.points.slice(-64).map((n) => roundCoord(n));
      return {
        id: el.id.slice(0, 64),
        type: 'laser',
        color: el.color.slice(0, 16),
        size: Math.round(el.size),
        opacity: 1,
        points: pts,
        updatedAtMs: typeof el.updatedAtMs === 'number' ? el.updatedAtMs : Date.now(),
      };
    }
    return {};
  });
}

// Mandatory startup connectivity check
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();
