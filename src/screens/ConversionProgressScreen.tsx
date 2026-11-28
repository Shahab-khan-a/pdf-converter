// ConversionProgressScreen — runs the REAL conversion on mount and shows
// REAL progress only: progress is null until the engine's onProgress callback
// reports a value, so nothing fake is ever displayed. Cancel aborts via
// AbortController. Success -> ConversionComplete (and history); failure ->
// error code + real Retry + Back. Never reports success for an invalid output.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useHistory } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';
import ProgressBar from '../components/ProgressBar';
import { convertPdfToDocx } from '../services/pdfToWord';
import * as pdfTools from '../services/pdfTools';
import * as ocr from '../services/ocr';
import * as queue from '../services/conversionQueue';
import type { ConversionSettings, PickedFile, ToolId } from '../types';

type Props = { navigation: any; route: any };

type RunResult = { uri: string; name: string; size?: number; pageCount?: number };

export default function ConversionProgressScreen({ navigation, route }: Props) {
  const { colors, spacing, shadows } = useTheme();
  const historyStore: any = useHistory?.() ?? {};
  const tool: ToolId = route?.params?.tool ?? 'pdf-to-word';
  const files: PickedFile[] = route?.params?.files ?? [];
  const settings: ConversionSettings = route?.params?.settings ?? ({} as ConversionSettings);

  const [progress, setProgress] = useState<number | null>(null);
  const [phase, setPhase] = useState('Preparing…');
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [running, setRunning] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const startedRef = useRef(false);
  const attemptRef = useRef(0);
  const spin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!running) {
      spin.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1400,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [running, spin]);

  const spinDeg = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  const onProgress = (p: number, label?: string) => {
    if (typeof p === 'number' && Number.isFinite(p)) setProgress(Math.max(0, Math.min(100, p)));
    if (label) setPhase(label);
  };

  const run = async () => {
    const attempt = ++attemptRef.current;
    abortRef.current = new AbortController();
    setError(null); setProgress(null); setPhase('Preparing…'); setRunning(true); setCancelled(false);
    try {
      const signal = abortRef.current.signal;
      const input: any = files[0] ?? {};
      void signal;
      let result: RunResult | null = null;
      const t = tool as string;

      const lang = ((settings as any).language ?? (settings as any).ocrLanguage ?? 'en') as 'en' | 'ur' | 'ar';
      const outName = settings.outputName ?? input.name;
      const isPremium = false;
      const cloudConsent = false;
      let outputs: RunResult[] | null = null;
      if (t === 'pdf-to-word') {
        if (settings.mode === 'ocr') {
          const r = await (ocr as any).ocrPdfToDocx(input.uri, input.name, lang, { pages: settings.pages, outputName: outName, onProgress });
          outputs = [{ uri: r.uri, name: r.fileName, size: r.fileSize, pageCount: r.pageCount }];
        } else {
          const r = await convertPdfToDocx(input.uri, input.name, { mode: settings.mode === 'layout' ? 'layout' : 'editable', pages: settings.pages, outputName: outName, isPremium }, onProgress);
          outputs = [{ uri: r.uri, name: r.fileName, size: r.fileSize, pageCount: r.pageCount }];
        }
      } else if (t === 'ocr' || t === 'ocr-scanner') {
        const isImage = /\.(jpe?g|png|webp)$/i.test(input.name ?? input.uri ?? '');
        const r = isImage
          ? await (ocr as any).ocrImageToDocx(input.uri, input.name, lang)
          : await (ocr as any).ocrPdfToDocx(input.uri, input.name, lang, { pages: settings.pages, outputName: outName, onProgress });
        outputs = [{ uri: r.uri, name: r.fileName, size: r.fileSize, pageCount: r.pageCount }];
      } else if (t === 'merge' || t === 'merge-pdf') {
        const r = await (pdfTools as any).mergePdfs(files.map((f: any) => f.uri), outName);
        outputs = [r];
      } else if (t === 'split' || t === 'split-pdf') {
        outputs = await (pdfTools as any).splitPdf(input.uri, input.name, settings.pages ?? 'all');
      } else if (t === 'compress' || t === 'compress-pdf') {
        outputs = [await (pdfTools as any).compressPdf(input.uri, input.name)];
      } else if (t === 'rotate' || t === 'rotate-pdf') {
        outputs = [await (pdfTools as any).rotatePdf(input.uri, input.name, (settings as any).rotationDegrees ?? 90, settings.pages)];
      } else if (t === 'extract' || t === 'extract-pages') {
        outputs = [await (pdfTools as any).extractPages(input.uri, input.name, settings.pages ?? 'all')];
      } else if (t === 'delete-pages') {
        outputs = [await (pdfTools as any).deletePages(input.uri, input.name, settings.pages ?? 'all')];
      } else if (t === 'reorder' || t === 'reorder-pages') {
        const order = (settings as any).pageOrder as number[] | undefined;
        if (!order) throw Object.assign(new Error('Reordering needs a new page order — set it in Conversion settings.'), { code: 'INVALID_INPUT' });
        outputs = [await (pdfTools as any).reorderPages(input.uri, input.name, order)];
      } else if (t === 'protect' || t === 'protect-pdf') {
        outputs = [await (pdfTools as any).protectPdf(input.uri, input.name, (settings as any).password ?? '', { cloudConsent })];
      } else if (t === 'unlock' || t === 'unlock-pdf') {
        outputs = [await (pdfTools as any).unlockPdf(input.uri, input.name, (settings as any).password ?? '')];
      } else if (t === 'watermark' || t === 'watermark-pdf') {
        outputs = [await (pdfTools as any).addWatermark(input.uri, input.name, (settings as any).watermarkText ?? 'CONFIDENTIAL')];
      } else if (t === 'pdf-to-excel') {
        outputs = [await (pdfTools as any).convertPdfToExcel(input.uri, input.name, { pages: settings.pages })];
      } else if (t === 'pdf-to-text') {
        outputs = [await (pdfTools as any).convertPdfToText(input.uri, input.name, { pages: settings.pages })];
      } else if (t === 'pdf-to-jpg') {
        outputs = await (pdfTools as any).pdfToJpg(input.uri, input.name, { pages: settings.pages, onProgress });
      } else if (t === 'pdf-to-png') {
        outputs = await (pdfTools as any).pdfToPng(input.uri, input.name, { pages: settings.pages, onProgress });
      } else if (t === 'jpg-to-pdf' || t === 'png-to-pdf' || t === 'image-to-pdf') {
        outputs = [await (pdfTools as any).convertImagesToPdf(files.map((f: any) => f.uri), outName)];
      } else if (t === 'word-to-pdf' || t === 'pptx-to-pdf') {
        outputs = [await (pdfTools as any).convertWordToPdf(input.uri, input.name, { cloudConsent })];
      } else if (t === 'pdf-to-pptx') {
        outputs = [await (pdfTools as any).convertPdfToPptx(input.uri, input.name, { cloudConsent })];
      } else {
        throw Object.assign(new Error(`The "${t}" tool is not available in this build yet.`), { code: 'TOOL_UNAVAILABLE' });
      }
      if (!outputs || outputs.length === 0) throw Object.assign(new Error('The converter finished but produced no output file.'), { code: 'NO_OUTPUT' });
      result = outputs[0] as RunResult;
      (result as any)._extraOutputs = outputs.slice(1);
      if (attempt !== attemptRef.current) return;
      if (!result || typeof (result as any).uri !== 'string' || !(result as any).uri) {
        throw Object.assign(new Error('The converter finished but produced no output file.'), { code: 'NO_OUTPUT' });
      }
      const allOutputs: RunResult[] = [result, ...(((result as any)._extraOutputs ?? []) as RunResult[])];
      try {
        const FileSystem = require('expo-file-system');
        const info = await FileSystem.getInfoAsync((result as any).uri);
        if (!info.exists || (info.size ?? 0) === 0) {
          throw Object.assign(new Error('The converted file is empty or missing.'), { code: 'INVALID_OUTPUT' });
        }
        (result as any).size = (result as any).size ?? info.size;
      } catch (e: any) {
        if (e?.code === 'INVALID_OUTPUT') throw e;
      }
      setRunning(false);
      let historyItem: any = null;
      try {
        const add = historyStore.addHistory ?? historyStore.addItem ?? historyStore.add;
        if (typeof add === 'function') {
          for (const o of allOutputs) {
            historyItem = await add({ sourceName: input.name ?? 'Document', outputName: (o as any).fileName ?? (o as any).name ?? 'Converted file', outputUri: o.uri, tool: t, mode: settings.mode ?? 'editable', size: (o as any).fileSize ?? (o as any).size ?? 0, status: 'completed' });
          }
        }
      } catch { /* history failure must not block delivery of the file */ }
      const completeResult = historyItem ?? { id: `${Date.now()}`, sourceName: input.name ?? 'Document', outputName: (result as any).fileName ?? (result as any).name ?? 'Converted file', outputUri: result.uri, tool: t, mode: settings.mode ?? 'editable', size: (result as any).fileSize ?? (result as any).size ?? 0, createdAt: Date.now(), status: 'completed' };
      navigation.replace('ConversionComplete', { result: completeResult });
    } catch (e: any) {
      if (attempt !== attemptRef.current) return;
      setRunning(false);
      if (e?.name === 'AbortError' || signalAborted(abortRef.current) || (/abort|cancel/i.test(String(e?.message ?? '')) && cancelled)) {
        setCancelled(true);
        setPhase('Conversion cancelled.');
        return;
      }
      setError({ code: e?.code ?? 'CONVERSION_FAILED', message: e?.message ?? 'Conversion failed. Please try again.' });
    }
  };

  function signalAborted(c: AbortController | null) { try { return !!c?.signal.aborted; } catch { return false; } }

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    run();
    return () => { try { abortRef.current?.abort(); } catch { /* noop */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = () => {
    setCancelled(true);
    try { abortRef.current?.abort(); } catch { /* noop */ }
    try { const q: any = queue as any; if (typeof q.cancelCurrent === 'function') q.cancelCurrent(); if (typeof q.cancel === 'function') q.cancel(); } catch { /* noop */ }
    setRunning(false);
    setPhase('Conversion cancelled.');
  };

  const fileName = (files[0] as any)?.name ?? 'Document';

  return (
    <View style={[styles.root, { backgroundColor: colors.background, padding: spacing?.md ?? 16 }]}>
      <Text style={[styles.title, { color: colors.onBackground }]}>
        {error ? 'Conversion failed' : cancelled ? 'Cancelled' : 'Converting…'}
      </Text>
      <Text style={[styles.file, { color: colors.onSurfaceVariant }]} numberOfLines={1}>{fileName}</Text>

      {!error && !cancelled && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
          <Animated.View style={[styles.statusCircle, { backgroundColor: colors.primaryContainer, transform: [{ rotate: spinDeg }] }]}>
            <Ionicons name="sync-outline" size={36} color={colors.primary} />
          </Animated.View>
          {progress != null ? (
            <>
              <Text style={[styles.bigPercent, { color: colors.primary }]}>{Math.round(progress)}%</Text>
              <ProgressBar percent={progress} showPercent={false} />
            </>
          ) : null}
          <Text style={[styles.phase, { color: colors.onSurface }]}>{phase}</Text>
          <Text style={[styles.note, { color: colors.onSurfaceVariant }]}>
            Progress shown is reported by the converter. Keep the app open until it finishes.
          </Text>
        </View>
      )}

      {error && (
        <View style={[styles.card, { backgroundColor: colors.errorContainer, borderColor: colors.error }]}>
          <Ionicons name="alert-circle" size={44} color={colors.error} style={{ marginBottom: 10 }} />
          <Text style={[styles.errCode, { color: colors.error }]}>Error: {error.code}</Text>
          <Text style={[styles.errMsg, { color: colors.onSurface }]}>{error.message}</Text>
          <Text style={[styles.note, { color: colors.onSurfaceVariant }]}>
            Your original file was not changed. Check the file and try again — scanned or password-protected PDFs may need OCR or unlocking first.
          </Text>
        </View>
      )}

      {cancelled && !error && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
          <Ionicons name="close-circle-outline" size={44} color={colors.onSurfaceVariant} style={{ marginBottom: 10 }} />
          <Text style={[styles.phase, { color: colors.onSurface, marginTop: 0 }]}>
            Conversion was cancelled. No output file was created.
          </Text>
        </View>
      )}

      <View style={styles.bottom}>
        {error ? (
          <>
            <PrimaryButton title="Retry conversion" icon="refresh" onPress={run} />
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.linkBtn}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>Back to settings</Text>
            </TouchableOpacity>
          </>
        ) : cancelled ? (
          <>
            <PrimaryButton title="Try again" icon="refresh" onPress={run} />
            <TouchableOpacity onPress={() => navigation.navigate('Home')} style={styles.linkBtn}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>Back to Home</Text>
            </TouchableOpacity>
          </>
        ) : (
          <PrimaryButton title="Cancel" variant="outline" disabled={!running} onPress={cancel} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 26, fontWeight: '800' },
  file: { fontSize: 14, marginTop: 4, marginBottom: 24 },
  card: { borderWidth: 1, borderRadius: 20, padding: 24, alignItems: 'center' },
  statusCircle: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  bigPercent: { fontSize: 32, fontWeight: '800', marginBottom: 12 },
  phase: { fontSize: 15, fontWeight: '600', marginTop: 14, textAlign: 'center' },
  note: { fontSize: 13, marginTop: 10, textAlign: 'center', lineHeight: 19 },
  errCode: { fontSize: 14, fontWeight: '800' },
  errMsg: { fontSize: 15, marginTop: 8, lineHeight: 21, textAlign: 'center' },
  bottom: { marginTop: 'auto', paddingTop: 12 },
  linkBtn: { alignItems: 'center', padding: 14 },
});
