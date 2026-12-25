import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import PrimaryButton from '../components/PrimaryButton';
import {
  applyPdfEdits,
  loadPdfEditorSession,
  type PdfEditorPagePreview,
  type PdfEditorSession,
} from '../services/pdfEditor';
import { trackAnalyticsEvent } from '../services/firebase';
import { useHistory } from '../store/AppContext';
import { useTheme } from '../theme';
import { showAlert } from '../utils/dialog';
import type {
  PdfEditItem,
  PdfHighlightEdit,
  PdfStrokeEdit,
  PdfTextEdit,
  PickedFile,
} from '../types';

type Props = { navigation: any; route: any };
type EditorTool = 'text' | 'highlight' | 'draw' | 'erase';

const TEXT_COLORS = ['#111827', '#4B5563', '#144A9C', '#DC2626', '#16A34A', '#FFFFFF'];
const HIGHLIGHT_COLORS = ['#FACC15', '#4ADE80', '#60A5FA', '#F472B6'];

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Render a polyline stroke as rotated View segments (works on Web + Native without react-native-svg). */
function StrokeOverlay({
  points,
  color,
  strokeWidth,
  canvasWidth,
  canvasHeight,
}: {
  points: Array<{ x: number; y: number }>;
  color: string;
  strokeWidth: number;
  canvasWidth: number;
  canvasHeight: number;
}) {
  if (points.length === 0 || canvasWidth <= 0 || canvasHeight <= 0) return null;
  if (points.length === 1) {
    const p = points[0];
    return (
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: p.x * canvasWidth - strokeWidth / 2,
          top: p.y * canvasHeight - strokeWidth / 2,
          width: strokeWidth,
          height: strokeWidth,
          borderRadius: strokeWidth / 2,
          backgroundColor: color,
        }}
      />
    );
  }
  return (
    <>
      {points.slice(1).map((p2, idx) => {
        const p1 = points[idx];
        const x1 = p1.x * canvasWidth;
        const y1 = p1.y * canvasHeight;
        const x2 = p2.x * canvasWidth;
        const y2 = p2.y * canvasHeight;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        if (len < 0.5) return null;
        const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        return (
          <View
            key={idx}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: cx - len / 2,
              top: cy - strokeWidth / 2,
              width: len + strokeWidth * 0.4,
              height: strokeWidth,
              borderRadius: strokeWidth / 2,
              backgroundColor: color,
              transform: [{ rotate: `${angleDeg}deg` }],
            }}
          />
        );
      })}
    </>
  );
}

/** Interactive inline text box with move handle and width resize handle directly on the PDF page. */
function InlineTextBox({
  item,
  isActive,
  canvasWidth,
  canvasHeight,
  pageWidthPt,
  accentColor,
  onSelect,
  onChangeText,
  onUpdateBox,
}: {
  item: PdfTextEdit;
  isActive: boolean;
  canvasWidth: number;
  canvasHeight: number;
  pageWidthPt: number;
  accentColor: string;
  onSelect: () => void;
  onChangeText: (text: string) => void;
  onUpdateBox: (patch: Partial<PdfTextEdit>) => void;
}) {
  const scale = canvasWidth / (pageWidthPt || 612);
  const displayFontSize = Math.max(7, item.fontSize * scale);
  const boxWidthNorm = item.width ?? Math.max(0.28, Math.min(0.65, 1 - item.x - 0.02));
  const boxWidthPx = Math.max(48, Math.min(canvasWidth - item.x * canvasWidth - 2, boxWidthNorm * canvasWidth));
  const coverH = item.coverHeight ? Math.max(displayFontSize * 1.15, item.coverHeight * canvasHeight) : undefined;

  const moveStartRef = useRef<{ x: number; y: number }>({ x: item.x, y: item.y });
  const moveResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          moveStartRef.current = { x: item.x, y: item.y };
        },
        onPanResponderMove: (_evt, g) => {
          if (canvasWidth <= 0 || canvasHeight <= 0) return;
          const nx = Math.max(0.01, Math.min(0.92, moveStartRef.current.x + g.dx / canvasWidth));
          const ny = Math.max(0.01, Math.min(0.95, moveStartRef.current.y + g.dy / canvasHeight));
          onUpdateBox({ x: nx, y: ny });
        },
      }),
    [item.x, item.y, canvasWidth, canvasHeight, onUpdateBox],
  );

  const resizeStartRef = useRef<number>(boxWidthNorm);
  const resizeResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          resizeStartRef.current = boxWidthNorm;
        },
        onPanResponderMove: (_evt, g) => {
          if (canvasWidth <= 0) return;
          const maxW = Math.max(0.15, 0.98 - item.x);
          const nextW = Math.max(0.12, Math.min(maxW, resizeStartRef.current + g.dx / canvasWidth));
          onUpdateBox({ width: nextW });
        },
      }),
    [boxWidthNorm, item.x, canvasWidth, onUpdateBox],
  );

  const bgColor = item.backgroundColor ?? 'transparent';

  if (!isActive) {
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onSelect}
        style={{
          position: 'absolute',
          left: item.x * canvasWidth,
          top: item.y * canvasHeight,
          width: boxWidthPx,
          minHeight: coverH,
          backgroundColor: bgColor,
          paddingHorizontal: item.backgroundColor ? 2 : 0,
          borderRadius: 2,
        }}>
        <Text
          style={{
            color: item.color,
            fontSize: displayFontSize,
            lineHeight: displayFontSize * 1.15,
            fontWeight: item.bold ? '700' : '400',
            fontStyle: item.italic ? 'italic' : 'normal',
          }}>
          {item.text}
        </Text>
      </TouchableOpacity>
    );
  }

  return (
    <View
      style={{
        position: 'absolute',
        left: item.x * canvasWidth,
        top: item.y * canvasHeight,
        width: boxWidthPx,
        minHeight: coverH,
        backgroundColor: item.backgroundColor ?? 'rgba(255,255,255,0.12)',
        borderWidth: 1.5,
        borderStyle: 'dashed',
        borderColor: accentColor,
        borderRadius: 4,
        paddingHorizontal: 2,
        paddingVertical: 1,
        zIndex: 20,
      }}>
      {/* Top-left drag handle to move text box freely on the page */}
      <View
        {...moveResponder.panHandlers}
        style={[styles.dragHandle, { backgroundColor: accentColor }]}>
        <Ionicons name="move" size={12} color="#FFFFFF" />
      </View>

      <TextInput
        value={item.text}
        onChangeText={onChangeText}
        autoFocus
        multiline
        placeholder="Type here…"
        placeholderTextColor="#94A3B8"
        style={[
          styles.inlineTextInput,
          {
            color: item.color,
            fontSize: displayFontSize,
            lineHeight: displayFontSize * 1.15,
            fontWeight: item.bold ? '700' : '400',
            fontStyle: item.italic ? 'italic' : 'normal',
          },
          Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
        ]}
      />

      {/* Right-edge resize handle to adjust text box wrap width */}
      <View
        {...resizeResponder.panHandlers}
        style={[styles.resizeHandle, { backgroundColor: accentColor }]}>
        <Ionicons name="swap-horizontal" size={12} color="#FFFFFF" />
      </View>
    </View>
  );
}

export default function PdfEditorScreen({ navigation, route }: Props): React.JSX.Element {
  const { colors, shadows } = useTheme();
  const historyStore: any = useHistory?.() ?? {};
  const file: PickedFile = route?.params?.file ?? { uri: '', name: 'document.pdf', size: 0 };

  const [session, setSession] = useState<PdfEditorSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [preview, setPreview] = useState<PdfEditorPagePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [tool, setTool] = useState<EditorTool>('text');
  const [color, setColor] = useState<string>(TEXT_COLORS[0]);
  const [fontSize, setFontSize] = useState<number>(16);
  const [bold, setBold] = useState<boolean>(false);
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const [coverBg, setCoverBg] = useState<boolean>(true);

  const [edits, setEdits] = useState<PdfEditItem[]>([]);
  const [activeTextId, setActiveTextId] = useState<string | null>(null);
  const [draftHighlight, setDraftHighlight] = useState<PdfHighlightEdit | null>(null);
  const [draftStroke, setDraftStroke] = useState<PdfStrokeEdit | null>(null);
  const [saving, setSaving] = useState(false);

  const [containerWidth, setContainerWidth] = useState(340);
  const canvasRef = useRef<View | null>(null);
  const canvasBoxRef = useRef<{ x: number; y: number; width: number; height: number }>({
    x: 0,
    y: 0,
    width: 340,
    height: 440,
  });

  useEffect(() => {
    let mounted = true;
    let activeSession: PdfEditorSession | null = null;
    setLoading(true);
    setLoadError(null);
    loadPdfEditorSession(file.uri)
      .then((s) => {
        if (!mounted) {
          void s.dispose();
          return;
        }
        activeSession = s;
        setSession(s);
        setCurrentPage(1);
      })
      .catch((err: any) => {
        if (!mounted) return;
        setLoadError(err?.message ?? 'Could not open this PDF for editing.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
      if (activeSession) void activeSession.dispose();
    };
  }, [file.uri]);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    setPreviewLoading(true);
    session
      .renderPreview(currentPage)
      .then((p) => {
        if (!cancelled) setPreview(p);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session, currentPage]);

  const pageMeta = session?.pages[currentPage - 1];
  const aspectRatio = pageMeta && pageMeta.height > 0 ? pageMeta.width / pageMeta.height : 0.77;
  const canvasWidth = Math.max(240, containerWidth);
  const canvasHeight = Math.round(canvasWidth / aspectRatio);

  const updateCanvasBounds = useCallback(() => {
    const node = canvasRef.current as unknown as {
      getBoundingClientRect?: () => { left: number; top: number; width: number; height: number };
      measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void;
    } | null;
    if (!node) return;
    if (Platform.OS === 'web' && typeof node.getBoundingClientRect === 'function') {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        canvasBoxRef.current = { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
      }
      return;
    }
    if (typeof node.measureInWindow === 'function') {
      node.measureInWindow((x, y, w, h) => {
        if (w > 0 && h > 0) {
          canvasBoxRef.current = { x, y, width: w, height: h };
        }
      });
    }
  }, []);

  const toNormalized = useCallback(
    (evt: any): { x: number; y: number } => {
      const ne = evt?.nativeEvent ?? {};
      const box = canvasBoxRef.current;
      let lx = typeof ne.locationX === 'number' ? ne.locationX : 0;
      let ly = typeof ne.locationY === 'number' ? ne.locationY : 0;
      if (typeof ne.pageX === 'number' && typeof ne.pageY === 'number' && box.width > 0) {
        const scrollX = Platform.OS === 'web' && typeof window !== 'undefined' ? window.scrollX : 0;
        const scrollY = Platform.OS === 'web' && typeof window !== 'undefined' ? window.scrollY : 0;
        lx = ne.pageX - scrollX - box.x;
        ly = ne.pageY - scrollY - box.y;
      }
      const w = box.width || canvasWidth;
      const h = box.height || canvasHeight;
      return {
        x: Math.max(0, Math.min(1, lx / w)),
        y: Math.max(0, Math.min(1, ly / h)),
      };
    },
    [canvasWidth, canvasHeight],
  );

  const pageEdits = useMemo(
    () => edits.filter((item) => item.page === currentPage),
    [edits, currentPage],
  );

  const activeTextEdit = useMemo(
    () =>
      edits.find(
        (item): item is PdfTextEdit => item.id === activeTextId && item.kind === 'text',
      ) ?? null,
    [edits, activeTextId],
  );

  const updateTextEdit = useCallback((id: string, patch: Partial<PdfTextEdit>) => {
    setEdits((prev) =>
      prev.map((item) => (item.id === id && item.kind === 'text' ? { ...item, ...patch } : item)),
    );
  }, []);

  const finishActiveText = useCallback(() => {
    if (!activeTextId) return;
    setEdits((prev) =>
      prev.filter((item) => {
        if (item.id !== activeTextId || item.kind !== 'text') return true;
        return item.text.trim().length > 0;
      }),
    );
    setActiveTextId(null);
  }, [activeTextId]);

  const placeOrSelectInlineText = useCallback(
    (pt: { x: number; y: number }) => {
      // Remove any previously empty text boxes so blank ghost labels are never left behind.
      setEdits((prev) =>
        prev.filter((item) => item.kind !== 'text' || item.text.trim().length > 0),
      );

      // 1. Check if user tapped an existing PDF text line token to edit in-place.
      const tokens = preview?.textTokens ?? [];
      const hitToken = tokens.find(
        (t) =>
          pt.x >= t.x - 0.015 &&
          pt.x <= t.x + t.width + 0.025 &&
          pt.y >= t.y - 0.01 &&
          pt.y <= t.y + t.height + 0.015,
      );

      const id = uid('txt');
      if (hitToken) {
        const nextFont = Math.max(5, Math.min(48, Math.round(hitToken.fontSize * 10) / 10));
        const nextEdit: PdfTextEdit = {
          id,
          kind: 'text',
          page: currentPage,
          x: hitToken.x,
          y: hitToken.y,
          width: Math.max(0.16, Math.min(0.96 - hitToken.x, hitToken.width + 0.03)),
          backgroundColor: hitToken.backgroundColor,
          coverWidth: hitToken.width,
          coverHeight: hitToken.height,
          text: hitToken.str,
          fontSize: nextFont,
          color: hitToken.color,
          bold: hitToken.bold,
          italic: hitToken.italic,
        };
        setFontSize(nextFont);
        setBold(hitToken.bold);
        setColor(hitToken.color);
        setCoverBg(Boolean(hitToken.backgroundColor));
        setEdits((prev) => [...prev, nextEdit]);
        setActiveTextId(id);
        return;
      }

      // 2. Blank spot: create an empty inline text box directly where the user clicked.
      const nextEdit: PdfTextEdit = {
        id,
        kind: 'text',
        page: currentPage,
        x: Math.min(0.75, pt.x),
        y: Math.min(0.9, pt.y),
        width: Math.max(0.3, Math.min(0.55, 0.96 - pt.x)),
        backgroundColor: coverBg ? '#FFFFFF' : undefined,
        text: '',
        fontSize,
        color,
        bold,
      };
      setEdits((prev) => [...prev, nextEdit]);
      setActiveTextId(id);
    },
    [activeTextId, preview, currentPage, color, coverBg, fontSize, bold],
  );

  const eraseAtPoint = useCallback(
    (pt: { x: number; y: number }) => {
      setEdits((prev) => {
        for (let i = prev.length - 1; i >= 0; i--) {
          const item = prev[i];
          if (item.page !== currentPage) continue;
          if (item.kind === 'highlight') {
            if (
              pt.x >= item.x - 0.02 &&
              pt.x <= item.x + item.width + 0.02 &&
              pt.y >= item.y - 0.02 &&
              pt.y <= item.y + item.height + 0.02
            ) {
              return [...prev.slice(0, i), ...prev.slice(i + 1)];
            }
          } else if (item.kind === 'text') {
            const boxW = item.width ?? 0.35;
            if (
              pt.x >= item.x - 0.02 &&
              pt.x <= item.x + boxW + 0.02 &&
              pt.y >= item.y - 0.02 &&
              pt.y <= item.y + 0.08
            ) {
              if (activeTextId === item.id) setActiveTextId(null);
              return [...prev.slice(0, i), ...prev.slice(i + 1)];
            }
          } else if (item.kind === 'draw') {
            const hit = item.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 0.04);
            if (hit) {
              return [...prev.slice(0, i), ...prev.slice(i + 1)];
            }
          }
        }
        return prev;
      });
    },
    [currentPage, activeTextId],
  );

  const dragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const strokePointsRef = useRef<Array<{ x: number; y: number }>>([]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => tool === 'highlight' || tool === 'draw',
        onPanResponderGrant: (evt) => {
          updateCanvasBounds();
          const pt = toNormalized(evt);
          dragOriginRef.current = pt;

          if (tool === 'text') {
            placeOrSelectInlineText(pt);
          } else if (tool === 'erase') {
            eraseAtPoint(pt);
          } else if (tool === 'highlight') {
            finishActiveText();
            setDraftHighlight({
              id: 'draft-hl',
              kind: 'highlight',
              page: currentPage,
              x: pt.x,
              y: pt.y,
              width: 0.02,
              height: 0.03,
              color,
              opacity: 0.38,
            });
          } else if (tool === 'draw') {
            finishActiveText();
            strokePointsRef.current = [pt];
            setDraftStroke({
              id: 'draft-draw',
              kind: 'draw',
              page: currentPage,
              points: [pt],
              color,
              strokeWidth,
            });
          }
        },
        onPanResponderMove: (evt) => {
          const origin = dragOriginRef.current;
          if (!origin) return;
          const pt = toNormalized(evt);

          if (tool === 'highlight') {
            const x = Math.min(origin.x, pt.x);
            const y = Math.min(origin.y, pt.y);
            const width = Math.max(0.02, Math.abs(pt.x - origin.x));
            const height = Math.max(0.025, Math.abs(pt.y - origin.y));
            setDraftHighlight({
              id: 'draft-hl',
              kind: 'highlight',
              page: currentPage,
              x,
              y,
              width,
              height,
              color,
              opacity: 0.38,
            });
          } else if (tool === 'draw') {
            const pts = strokePointsRef.current;
            const last = pts[pts.length - 1];
            if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.004) {
              const next = [...pts, pt];
              strokePointsRef.current = next;
              setDraftStroke({
                id: 'draft-draw',
                kind: 'draw',
                page: currentPage,
                points: next,
                color,
                strokeWidth,
              });
            }
          }
        },
        onPanResponderRelease: () => {
          if (tool === 'highlight' && draftHighlight) {
            setEdits((prev) => [
              ...prev,
              {
                ...draftHighlight,
                id: uid('hl'),
                width: Math.max(0.05, draftHighlight.width),
                height: Math.max(0.03, draftHighlight.height),
              },
            ]);
            setDraftHighlight(null);
          } else if (tool === 'draw' && strokePointsRef.current.length > 0) {
            setEdits((prev) => [
              ...prev,
              {
                id: uid('draw'),
                kind: 'draw',
                page: currentPage,
                points: strokePointsRef.current,
                color,
                strokeWidth,
              },
            ]);
            strokePointsRef.current = [];
            setDraftStroke(null);
          }
          dragOriginRef.current = null;
        },
        onPanResponderTerminate: () => {
          setDraftHighlight(null);
          setDraftStroke(null);
          strokePointsRef.current = [];
          dragOriginRef.current = null;
        },
      }),
    [
      tool,
      currentPage,
      color,
      strokeWidth,
      draftHighlight,
      updateCanvasBounds,
      toNormalized,
      placeOrSelectInlineText,
      eraseAtPoint,
      finishActiveText,
    ],
  );

  const selectTool = (next: EditorTool) => {
    if (next !== 'text') finishActiveText();
    setTool(next);
    if (next === 'highlight' && !HIGHLIGHT_COLORS.includes(color)) {
      setColor(HIGHLIGHT_COLORS[0]);
    } else if ((next === 'text' || next === 'draw') && HIGHLIGHT_COLORS.includes(color)) {
      setColor(TEXT_COLORS[0]);
    }
  };

  const applyColor = (c: string) => {
    setColor(c);
    if (activeTextEdit) {
      updateTextEdit(activeTextEdit.id, { color: c });
    }
  };

  const adjustFontSize = (delta: number) => {
    const base = activeTextEdit ? activeTextEdit.fontSize : fontSize;
    const next = Math.max(5, Math.min(48, Math.round((base + delta) * 10) / 10));
    setFontSize(next);
    if (activeTextEdit) {
      updateTextEdit(activeTextEdit.id, { fontSize: next });
    }
  };

  const toggleBold = () => {
    const current = activeTextEdit ? Boolean(activeTextEdit.bold) : bold;
    const next = !current;
    setBold(next);
    if (activeTextEdit) {
      updateTextEdit(activeTextEdit.id, { bold: next });
    }
  };

  const toggleCoverBg = () => {
    const current = activeTextEdit ? Boolean(activeTextEdit.backgroundColor) : coverBg;
    const next = !current;
    setCoverBg(next);
    if (activeTextEdit) {
      updateTextEdit(activeTextEdit.id, { backgroundColor: next ? '#FFFFFF' : undefined });
    }
  };

  const deleteActiveText = () => {
    if (!activeTextId) return;
    setEdits((prev) => prev.filter((item) => item.id !== activeTextId));
    setActiveTextId(null);
  };

  const undoLast = () => {
    setActiveTextId(null);
    setEdits((prev) => {
      for (let i = prev.length - 1; i >= 0; i--) {
        if (prev[i].page === currentPage) {
          return [...prev.slice(0, i), ...prev.slice(i + 1)];
        }
      }
      return prev.slice(0, -1);
    });
  };

  const clearCurrentPage = () => {
    setActiveTextId(null);
    setEdits((prev) => prev.filter((item) => item.page !== currentPage));
  };

  const nonEmptyEdits = useMemo(
    () =>
      edits.filter(
        (e) => e.kind !== 'text' || e.text.trim().length > 0,
      ),
    [edits],
  );

  const handleSave = async () => {
    finishActiveText();
    if (nonEmptyEdits.length === 0) {
      showAlert('No edits yet', 'Tap on the page to add text, highlights, or drawings first.');
      return;
    }
    setSaving(true);
    try {
      const saved = await applyPdfEdits(file.uri, file.name, nonEmptyEdits);
      void trackAnalyticsEvent('pdf_edit_saved', {
        edit_count: nonEmptyEdits.length,
        page_count: saved.pageCount,
      });
      let historyItem: any = null;
      try {
        const add = historyStore.addHistory ?? historyStore.addItem ?? historyStore.add;
        if (typeof add === 'function') {
          historyItem = await add({
            sourceName: file.name ?? 'Document',
            outputName: saved.fileName,
            outputUri: saved.uri,
            tool: 'edit-pdf',
            mode: 'editable',
            size: saved.fileSize,
            status: 'completed',
          });
        }
      } catch {
        // Non-fatal history failure must not block delivering the saved PDF.
      }
      const completeResult = historyItem ?? {
        id: `${Date.now()}`,
        sourceName: file.name ?? 'Document',
        outputName: saved.fileName,
        outputUri: saved.uri,
        tool: 'edit-pdf',
        mode: 'editable',
        size: saved.fileSize,
        createdAt: Date.now(),
        status: 'completed',
      };
      navigation.replace('ConversionComplete', { result: completeResult });
    } catch (e: any) {
      showAlert('Could not save PDF', e?.message ?? 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const palette = useMemo(() => {
    if (tool === 'highlight') return HIGHLIGHT_COLORS;
    const active = activeTextEdit?.color;
    return active && !TEXT_COLORS.includes(active) ? [active, ...TEXT_COLORS] : TEXT_COLORS;
  }, [tool, activeTextEdit]);

  if (loading) {
    return (
      <View style={[styles.centerState, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.stateText, { color: colors.onSurfaceVariant }]}>
          Loading PDF pages…
        </Text>
      </View>
    );
  }

  if (loadError || !session) {
    return (
      <View style={[styles.centerState, { backgroundColor: colors.background }]}>
        <Ionicons name="alert-circle" size={44} color={colors.error} />
        <Text style={[styles.errTitle, { color: colors.error }]}>Cannot open PDF</Text>
        <Text style={[styles.stateText, { color: colors.onSurface }]}>
          {loadError ?? 'Unknown error'}
        </Text>
        <PrimaryButton title="Go back" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  const activeColor = activeTextEdit ? activeTextEdit.color : color;
  const activeSize = activeTextEdit ? activeTextEdit.fontSize : fontSize;
  const activeBold = activeTextEdit ? Boolean(activeTextEdit.bold) : bold;
  const activeCover = activeTextEdit ? Boolean(activeTextEdit.backgroundColor) : coverBg;

  const toolHint =
    tool === 'text'
      ? activeTextEdit
        ? 'Type directly on the page. Drag the move icon to reposition or ↔ to resize width.'
        : 'Click any existing PDF text or blank area to type directly on the page.'
      : tool === 'highlight'
        ? 'Drag across the page to place a highlight.'
        : tool === 'draw'
          ? 'Drag with finger or mouse to draw / sign.'
          : 'Tap any text, highlight, or stroke to erase it.';

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Top Page & Action Bar */}
      <View style={[styles.topBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.pageNav}>
          <TouchableOpacity
            onPress={() => {
              finishActiveText();
              setCurrentPage((p) => Math.max(1, p - 1));
            }}
            disabled={currentPage <= 1}
            style={styles.navBtn}
            accessibilityLabel="Previous page">
            <Ionicons
              name="chevron-back"
              size={20}
              color={currentPage <= 1 ? colors.outline : colors.primary}
            />
          </TouchableOpacity>
          <Text style={[styles.pageLabel, { color: colors.onSurface }]}>
            Page {currentPage} / {session.pageCount}
          </Text>
          <TouchableOpacity
            onPress={() => {
              finishActiveText();
              setCurrentPage((p) => Math.min(session.pageCount, p + 1));
            }}
            disabled={currentPage >= session.pageCount}
            style={styles.navBtn}
            accessibilityLabel="Next page">
            <Ionicons
              name="chevron-forward"
              size={20}
              color={currentPage >= session.pageCount ? colors.outline : colors.primary}
            />
          </TouchableOpacity>
        </View>

        <View style={styles.topActions}>
          <TouchableOpacity
            onPress={undoLast}
            disabled={edits.length === 0}
            style={[styles.smallBtn, { borderColor: colors.border }]}
            accessibilityLabel="Undo last edit">
            <Ionicons
              name="arrow-undo-outline"
              size={17}
              color={edits.length === 0 ? colors.outline : colors.onSurface}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={clearCurrentPage}
            disabled={pageEdits.length === 0}
            style={[styles.smallBtn, { borderColor: colors.border }]}
            accessibilityLabel="Clear current page edits">
            <Ionicons
              name="trash-outline"
              size={17}
              color={pageEdits.length === 0 ? colors.outline : colors.error}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* Tool Selector & Live Text Adjustment Bar */}
      <View style={[styles.toolBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.toolRow}>
          {(
            [
              { id: 'text', label: 'Text', icon: 'text-outline' },
              { id: 'highlight', label: 'Highlight', icon: 'color-wand-outline' },
              { id: 'draw', label: 'Draw / Sign', icon: 'pencil-outline' },
              { id: 'erase', label: 'Erase', icon: 'backspace-outline' },
            ] as const
          ).map((item) => {
            const active = tool === item.id;
            return (
              <TouchableOpacity
                key={item.id}
                onPress={() => selectTool(item.id)}
                style={[
                  styles.toolChip,
                  {
                    backgroundColor: active ? colors.primaryContainer : colors.surfaceVariant,
                    borderColor: active ? colors.primary : 'transparent',
                  },
                ]}>
                <Ionicons
                  name={item.icon}
                  size={16}
                  color={active ? colors.primary : colors.onSurfaceVariant}
                />
                <Text
                  style={[
                    styles.toolChipText,
                    { color: active ? colors.primary : colors.onSurfaceVariant },
                  ]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {tool !== 'erase' && (
          <View style={styles.optionsRow}>
            <View style={styles.swatchRow}>
              {palette.map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => applyColor(c)}
                  style={[
                    styles.swatch,
                    {
                      backgroundColor: c,
                      borderColor:
                        activeColor === c
                          ? colors.primary
                          : c.toUpperCase() === '#FFFFFF'
                            ? colors.border
                            : 'transparent',
                      borderWidth: activeColor === c ? 2.5 : c.toUpperCase() === '#FFFFFF' ? 1 : 0,
                    },
                  ]}
                />
              ))}
            </View>

            {tool === 'text' && (
              <View style={styles.sizeRow}>
                <TouchableOpacity
                  onPress={() => adjustFontSize(-1)}
                  style={[styles.adjBtn, { backgroundColor: colors.surfaceVariant }]}>
                  <Text style={[styles.adjBtnText, { color: colors.onSurface }]}>A-</Text>
                </TouchableOpacity>
                <Text style={[styles.sizeReadout, { color: colors.onSurface }]}>{activeSize}pt</Text>
                <TouchableOpacity
                  onPress={() => adjustFontSize(1)}
                  style={[styles.adjBtn, { backgroundColor: colors.surfaceVariant }]}>
                  <Text style={[styles.adjBtnText, { color: colors.onSurface }]}>A+</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={toggleBold}
                  style={[
                    styles.adjBtn,
                    {
                      backgroundColor: activeBold
                        ? colors.primaryContainer
                        : colors.surfaceVariant,
                      borderColor: activeBold ? colors.primary : 'transparent',
                      borderWidth: 1,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '800',
                      color: activeBold ? colors.primary : colors.onSurfaceVariant,
                    }}>
                    B
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={toggleCoverBg}
                  style={[
                    styles.adjBtn,
                    {
                      backgroundColor: activeCover
                        ? colors.primaryContainer
                        : colors.surfaceVariant,
                      borderColor: activeCover ? colors.primary : 'transparent',
                      borderWidth: 1,
                    },
                  ]}>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: activeCover ? colors.primary : colors.onSurfaceVariant,
                    }}>
                    BG Cover
                  </Text>
                </TouchableOpacity>

                {activeTextEdit && (
                  <>
                    <TouchableOpacity
                      onPress={deleteActiveText}
                      style={[styles.adjBtn, { backgroundColor: colors.errorContainer }]}>
                      <Ionicons name="trash-outline" size={14} color={colors.error} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={finishActiveText}
                      style={[styles.adjBtn, { backgroundColor: colors.primary }]}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onPrimary }}>
                        Done
                      </Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            )}

            {tool === 'draw' && (
              <View style={styles.sizeRow}>
                {[2, 4, 6].map((w) => (
                  <TouchableOpacity
                    key={w}
                    onPress={() => setStrokeWidth(w)}
                    style={[
                      styles.sizePill,
                      {
                        backgroundColor:
                          strokeWidth === w ? colors.primary : colors.surfaceVariant,
                      },
                    ]}>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: strokeWidth === w ? colors.onPrimary : colors.onSurface,
                      }}>
                      {w}px
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        )}
        <Text style={[styles.hintText, { color: colors.onSurfaceVariant }]}>{toolHint}</Text>
      </View>

      {/* Interactive PDF Page Canvas */}
      <ScrollView
        style={styles.canvasScroll}
        contentContainerStyle={styles.canvasScrollContent}
        scrollEnabled={tool === 'text' || tool === 'erase'}>
        <View
          style={styles.canvasOuter}
          onLayout={(e) => {
            const w = Math.floor(e.nativeEvent.layout.width);
            if (w > 120) setContainerWidth(w);
          }}>
          <View
            ref={canvasRef}
            onLayout={updateCanvasBounds}
            style={[
              styles.pageCanvas,
              shadows.medium,
              {
                width: canvasWidth,
                height: canvasHeight,
                borderColor: colors.border,
              },
            ]}>
            {/* Background touch/drag layer for placing text, highlights, or freehand strokes */}
            <View
              {...panResponder.panHandlers}
              style={[StyleSheet.absoluteFill, styles.pageClip]}>
              {preview?.dataUrl ? (
                <Image
                  source={{ uri: preview.dataUrl }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="contain"
                />
              ) : (
                <View style={styles.fallbackPreview} pointerEvents="none">
                  <Text style={styles.fallbackHeader}>
                    Page {currentPage} preview ({Math.round(pageMeta?.width ?? 612)} ×{' '}
                    {Math.round(pageMeta?.height ?? 792)} pt)
                  </Text>
                  <Text style={styles.fallbackBody} numberOfLines={16}>
                    {preview?.textSnippet || 'Blank or scanned page — place edits on this page.'}
                  </Text>
                </View>
              )}
            </View>

            {previewLoading && (
              <View style={styles.previewSpinner} pointerEvents="none">
                <ActivityIndicator size="small" color={colors.primary} />
              </View>
            )}

            {/* Committed & Draft Highlights */}
            {[...pageEdits, ...(draftHighlight ? [draftHighlight] : [])]
              .filter((e): e is PdfHighlightEdit => e.kind === 'highlight')
              .map((hl) => (
                <View
                  key={hl.id}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: hl.x * canvasWidth,
                    top: hl.y * canvasHeight,
                    width: hl.width * canvasWidth,
                    height: hl.height * canvasHeight,
                    backgroundColor: hl.color,
                    opacity: hl.opacity ?? 0.38,
                    borderRadius: 3,
                  }}
                />
              ))}

            {/* Committed & Draft Freehand Strokes */}
            {[...pageEdits, ...(draftStroke ? [draftStroke] : [])]
              .filter((e): e is PdfStrokeEdit => e.kind === 'draw')
              .map((st) => (
                <StrokeOverlay
                  key={st.id}
                  points={st.points}
                  color={st.color}
                  strokeWidth={st.strokeWidth}
                  canvasWidth={canvasWidth}
                  canvasHeight={canvasHeight}
                />
              ))}

            {/* Inline Editable & Adjustable Text Boxes */}
            {pageEdits
              .filter((e): e is PdfTextEdit => e.kind === 'text')
              .map((tx) => (
                <InlineTextBox
                  key={tx.id}
                  item={tx}
                  isActive={tool === 'text' && activeTextId === tx.id}
                  canvasWidth={canvasWidth}
                  canvasHeight={canvasHeight}
                  pageWidthPt={pageMeta?.width ?? 612}
                  accentColor={colors.primary}
                  onSelect={() => {
                    if (tool === 'erase') {
                      setEdits((prev) => prev.filter((item) => item.id !== tx.id));
                      return;
                    }
                    setTool('text');
                    setFontSize(tx.fontSize);
                    setBold(Boolean(tx.bold));
                    setColor(tx.color);
                    setCoverBg(Boolean(tx.backgroundColor));
                    setActiveTextId(tx.id);
                  }}
                  onChangeText={(text) => updateTextEdit(tx.id, { text })}
                  onUpdateBox={(patch) => updateTextEdit(tx.id, patch)}
                />
              ))}
          </View>
        </View>
      </ScrollView>

      {/* Bottom Save Bar */}
      <View style={[styles.footer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <PrimaryButton
          title={
            saving
              ? 'Saving PDF…'
              : `Save edited PDF (${nonEmptyEdits.length} edit${nonEmptyEdits.length === 1 ? '' : 's'})`
          }
          icon="checkmark-circle-outline"
          disabled={saving || nonEmptyEdits.length === 0}
          onPress={handleSave}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  centerState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  stateText: { fontSize: 14, marginTop: 10, textAlign: 'center', marginBottom: 16 },
  errTitle: { fontSize: 18, fontWeight: '800', marginTop: 10 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  pageNav: { flexDirection: 'row', alignItems: 'center' },
  navBtn: { padding: 6 },
  pageLabel: { fontSize: 14, fontWeight: '700', marginHorizontal: 6 },
  topActions: { flexDirection: 'row', gap: 8 },
  smallBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolBar: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  toolRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  toolChipText: { fontSize: 12.5, fontWeight: '700' },
  optionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 8,
  },
  swatchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  swatch: { width: 22, height: 22, borderRadius: 11 },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sizeReadout: { fontSize: 11.5, fontWeight: '700', minWidth: 32, textAlign: 'center' },
  adjBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adjBtnText: { fontSize: 12, fontWeight: '800' },
  sizePill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  hintText: { fontSize: 11.5, marginTop: 6 },
  canvasScroll: { flex: 1 },
  canvasScrollContent: { padding: 14, alignItems: 'center' },
  canvasOuter: { width: '100%', maxWidth: 680, alignItems: 'center' },
  pageCanvas: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderRadius: 6,
    overflow: 'visible',
    position: 'relative',
  },
  pageClip: {
    borderRadius: 6,
    overflow: 'hidden',
  },
  fallbackPreview: { flex: 1, padding: 16, justifyContent: 'flex-start' },
  fallbackHeader: { fontSize: 12, fontWeight: '700', color: '#64748B', marginBottom: 8 },
  fallbackBody: { fontSize: 12, lineHeight: 18, color: '#334155' },
  previewSpinner: {
    position: 'absolute',
    right: 10,
    top: 10,
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: 12,
    padding: 6,
  },
  dragHandle: {
    position: 'absolute',
    left: -2,
    top: -20,
    width: 22,
    height: 18,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resizeHandle: {
    position: 'absolute',
    right: -10,
    top: '50%',
    marginTop: -10,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineTextInput: {
    padding: 0,
    margin: 0,
    fontWeight: '400',
    minHeight: 12,
  },
  footer: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
});
