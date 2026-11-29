import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

/**
 * Pure React Native 3D-styled document & tool illustrations matching the
 * PDF-to-Word app design (no external image assets required).
 */

export function AppLogoBadge(): React.JSX.Element {
  return (
    <View style={styles.appLogoWrap}>
      <View style={[styles.sRibbonTop, { backgroundColor: '#2563EB' }]} />
      <View style={[styles.sRibbonMid, { backgroundColor: '#60A5FA' }]} />
      <View style={[styles.sRibbonBot, { backgroundColor: '#1D4ED8' }]} />
    </View>
  );
}

export function RocketIllustration(): React.JSX.Element {
  return (
    <View style={styles.rocketBox}>
      <View style={styles.rocketFlameOuter} />
      <View style={styles.rocketFlameInner} />
      <Ionicons name="rocket" size={38} color="#1D4ED8" style={styles.rocketIcon} />
    </View>
  );
}

export function PdfMiniDoc({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }): React.JSX.Element {
  const scale = size === 'lg' ? 1.25 : size === 'sm' ? 0.68 : 0.85;
  return (
    <View style={[styles.docShadow, { transform: [{ scale }, { rotate: '-4deg' }] }]}>
      <View style={styles.pdfDoc}>
        <View style={styles.docFold} />
        <Ionicons name="document-text-outline" size={22} color="#FFFFFF" style={{ marginTop: 4 }} />
        <View style={styles.pdfLabelBar}>
          <Text style={styles.pdfLabelText}>PDF</Text>
        </View>
      </View>
    </View>
  );
}

export function WordMiniDoc({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }): React.JSX.Element {
  const scale = size === 'lg' ? 1.25 : size === 'sm' ? 0.68 : 0.85;
  return (
    <View style={[styles.wordWrap, { transform: [{ scale }] }]}>
      <View style={styles.wordPaper}>
        <View style={[styles.paperLine, { width: 24 }]} />
        <View style={[styles.paperLine, { width: 20 }]} />
        <View style={[styles.paperLine, { width: 24 }]} />
        <View style={[styles.paperLine, { width: 16 }]} />
      </View>
      <View style={styles.wordFrontBadge}>
        <Text style={styles.wordFrontText}>W</Text>
      </View>
    </View>
  );
}

export function HeroPdfToWordGraphic(): React.JSX.Element {
  return (
    <View style={styles.heroGraphic}>
      <PdfMiniDoc size="lg" />
      <View style={styles.heroArrowCircle}>
        <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
      </View>
      <WordMiniDoc size="lg" />
    </View>
  );
}

export type MockupToolKind =
  | 'pdf-to-word'
  | 'ocr-scanner'
  | 'pdf-to-excel'
  | 'pdf-to-jpg'
  | 'pdf-to-pptx'
  | 'all-tools';

export function ToolIllustration({ kind }: { kind: MockupToolKind }): React.JSX.Element {
  switch (kind) {
    case 'pdf-to-word':
      return (
        <View style={styles.illusRow}>
          <View style={[styles.halo, { backgroundColor: 'rgba(219,0,1,0.08)' }]} />
          <PdfMiniDoc size="sm" />
          <Ionicons name="arrow-forward" size={14} color="#144A9C" style={{ marginHorizontal: 3 }} />
          <WordMiniDoc size="sm" />
        </View>
      );
    case 'ocr-scanner':
      return (
        <View style={styles.illusCenter}>
          <View style={[styles.halo, { backgroundColor: 'rgba(20,74,156,0.10)' }]} />
          <View style={styles.scanFrame}>
            <View style={styles.scanDoc}>
              <View style={[styles.scanLine, { width: 18 }]} />
              <View style={[styles.scanLine, { width: 14 }]} />
              <View style={[styles.scanLine, { width: 18 }]} />
            </View>
            <View style={styles.lensBadge}>
              <Ionicons name="aperture" size={14} color="#93C5FD" />
            </View>
          </View>
        </View>
      );
    case 'pdf-to-excel':
      return (
        <View style={styles.illusRow}>
          <View style={[styles.halo, { backgroundColor: 'rgba(22,163,74,0.10)' }]} />
          <View style={styles.excelWrap}>
            <View style={styles.excelBack} />
            <View style={styles.excelFront}>
              <Text style={styles.tileLetter}>X</Text>
            </View>
          </View>
          <Ionicons name="arrow-forward" size={14} color="#16A34A" style={{ marginLeft: 6 }} />
        </View>
      );
    case 'pdf-to-jpg':
      return (
        <View style={styles.illusCenter}>
          <View style={[styles.halo, { backgroundColor: 'rgba(124,58,237,0.12)' }]} />
          <View style={styles.jpgTile}>
            <Ionicons name="image" size={26} color="#FFFFFF" />
          </View>
        </View>
      );
    case 'pdf-to-pptx':
      return (
        <View style={styles.illusCenter}>
          <View style={[styles.halo, { backgroundColor: 'rgba(234,88,12,0.10)' }]} />
          <View style={styles.pptWrap}>
            <View style={styles.pptCircle} />
            <View style={styles.pptFront}>
              <Text style={styles.tileLetter}>P</Text>
            </View>
          </View>
        </View>
      );
    case 'all-tools':
      return (
        <View style={styles.illusCenter}>
          <View style={[styles.halo, { backgroundColor: 'rgba(79,70,229,0.12)' }]} />
          <View style={styles.moreTile}>
            <View style={styles.moreDot} />
            <View style={styles.moreDot} />
            <View style={styles.moreDot} />
          </View>
        </View>
      );
  }
}

const styles = StyleSheet.create({
  appLogoWrap: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  sRibbonTop: {
    position: 'absolute',
    top: 4,
    left: 6,
    width: 24,
    height: 11,
    borderRadius: 4,
    transform: [{ skewX: '-22deg' }],
  },
  sRibbonMid: {
    position: 'absolute',
    width: 22,
    height: 10,
    borderRadius: 4,
    transform: [{ skewX: '22deg' }],
  },
  sRibbonBot: {
    position: 'absolute',
    bottom: 4,
    right: 6,
    width: 24,
    height: 11,
    borderRadius: 4,
    transform: [{ skewX: '-22deg' }],
  },
  rocketBox: {
    width: 52,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rocketIcon: {
    transform: [{ rotate: '6deg' }],
  },
  rocketFlameOuter: {
    position: 'absolute',
    bottom: 4,
    left: 6,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#F97316',
  },
  rocketFlameInner: {
    position: 'absolute',
    bottom: 6,
    left: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FACC15',
  },
  heroGraphic: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroArrowCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 6,
  },
  docShadow: {
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  pdfDoc: {
    width: 50,
    height: 62,
    borderRadius: 10,
    backgroundColor: '#DB0001',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    overflow: 'hidden',
  },
  docFold: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 14,
    height: 14,
    backgroundColor: '#FCA5A5',
    borderBottomLeftRadius: 6,
  },
  pdfLabelBar: {
    width: '100%',
    backgroundColor: '#B91C1C',
    paddingVertical: 3,
    alignItems: 'center',
  },
  pdfLabelText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  wordWrap: {
    width: 60,
    height: 62,
    justifyContent: 'center',
  },
  wordPaper: {
    position: 'absolute',
    right: 0,
    width: 46,
    height: 58,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    paddingLeft: 16,
    paddingTop: 14,
    gap: 5,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 6,
  },
  paperLine: {
    height: 3.5,
    borderRadius: 2,
    backgroundColor: '#93C5FD',
  },
  wordFrontBadge: {
    width: 34,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#144A9C',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  wordFrontText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
  },
  illusRow: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  illusCenter: {
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    width: 64,
    height: 50,
    borderRadius: 25,
  },
  scanFrame: {
    width: 48,
    height: 44,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#1D63ED',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanDoc: {
    width: 28,
    height: 32,
    borderRadius: 6,
    backgroundColor: '#2563EB',
    padding: 5,
    gap: 4,
    justifyContent: 'center',
  },
  scanLine: {
    height: 2.5,
    borderRadius: 1.5,
    backgroundColor: '#DBEAFE',
  },
  lensBadge: {
    position: 'absolute',
    right: -6,
    bottom: -5,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  excelWrap: {
    width: 44,
    height: 44,
    justifyContent: 'center',
  },
  excelBack: {
    position: 'absolute',
    right: 0,
    width: 34,
    height: 42,
    borderRadius: 8,
    backgroundColor: '#4ADE80',
  },
  excelFront: {
    width: 28,
    height: 30,
    borderRadius: 7,
    backgroundColor: '#15803D',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
  tileLetter: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
  },
  jpgTile: {
    width: 46,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#7C3AED',
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-5deg' }],
    elevation: 4,
  },
  pptWrap: {
    width: 50,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pptCircle: {
    position: 'absolute',
    right: 2,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FB923C',
  },
  pptFront: {
    position: 'absolute',
    left: 2,
    width: 28,
    height: 30,
    borderRadius: 7,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  moreTile: {
    width: 48,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#4F46E5',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    elevation: 4,
  },
  moreDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
});
