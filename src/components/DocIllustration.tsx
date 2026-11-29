import React from 'react';
import { Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';

/**
 * Real 3D-rendered UI illustrations bundled from assets/ui/, with lightweight
 * mini-doc badges for ConversionSettings / ConversionComplete summary cards.
 */

export type MockupToolKind =
  | 'pdf-to-word'
  | 'word-to-pdf'
  | 'ocr-scanner'
  | 'pdf-to-excel'
  | 'pdf-to-jpg'
  | 'pdf-to-png'
  | 'image-to-pdf'
  | 'pdf-to-pptx'
  | 'pptx-to-pdf'
  | 'pdf-to-text'
  | 'merge-pdf'
  | 'split-pdf'
  | 'compress-pdf'
  | 'rotate-pdf'
  | 'extract-pages'
  | 'delete-pages'
  | 'reorder-pages'
  | 'protect-pdf'
  | 'unlock-pdf'
  | 'watermark-pdf'
  | 'all-tools';

const TOOL_IMAGES: Record<MockupToolKind, ImageSourcePropType> = {
  'pdf-to-word': require('../../assets/ui/tool-pdf-word.jpg'),
  'word-to-pdf': require('../../assets/ui/tool-word-pdf.jpg'),
  'ocr-scanner': require('../../assets/ui/tool-scan-ocr.jpg'),
  'pdf-to-excel': require('../../assets/ui/tool-pdf-excel.jpg'),
  'pdf-to-jpg': require('../../assets/ui/tool-pdf-jpg.jpg'),
  'pdf-to-png': require('../../assets/ui/tool-pdf-png.jpg'),
  'image-to-pdf': require('../../assets/ui/tool-image-pdf.jpg'),
  'pdf-to-pptx': require('../../assets/ui/tool-pdf-ppt.jpg'),
  'pptx-to-pdf': require('../../assets/ui/tool-ppt-pdf.jpg'),
  'pdf-to-text': require('../../assets/ui/tool-pdf-text.jpg'),
  'merge-pdf': require('../../assets/ui/tool-merge-pdf.jpg'),
  'split-pdf': require('../../assets/ui/tool-split-pdf.jpg'),
  'compress-pdf': require('../../assets/ui/tool-compress-pdf.jpg'),
  'rotate-pdf': require('../../assets/ui/tool-rotate-pdf.jpg'),
  'extract-pages': require('../../assets/ui/tool-extract-pages.jpg'),
  'delete-pages': require('../../assets/ui/tool-delete-pages.jpg'),
  'reorder-pages': require('../../assets/ui/tool-reorder-pages.jpg'),
  'protect-pdf': require('../../assets/ui/tool-protect-pdf.jpg'),
  'unlock-pdf': require('../../assets/ui/tool-unlock-pdf.jpg'),
  'watermark-pdf': require('../../assets/ui/tool-watermark-pdf.jpg'),
  'all-tools': require('../../assets/ui/tool-more.jpg'),
};

export function AppLogoBadge(): React.JSX.Element {
  return (
    <Image
      source={require('../../assets/ui/logo-s.jpg')}
      style={styles.appLogoImg}
      resizeMode="cover"
    />
  );
}

export function HeroPdfToWordGraphic(): React.JSX.Element {
  return (
    <Image
      source={require('../../assets/ui/hero-pdf-word.jpg')}
      style={styles.heroImg}
      resizeMode="cover"
    />
  );
}

export function RocketIllustration(): React.JSX.Element {
  return (
    <Image
      source={require('../../assets/ui/rocket-3d.jpg')}
      style={styles.rocketImg}
      resizeMode="cover"
    />
  );
}

export function ToolIllustration({ kind }: { kind: MockupToolKind }): React.JSX.Element {
  return (
    <View style={styles.toolImgWrap}>
      <Image source={TOOL_IMAGES[kind]} style={styles.toolImg} resizeMode="contain" />
    </View>
  );
}

export function PdfMiniDoc({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }): React.JSX.Element {
  const scale = size === 'lg' ? 1.2 : size === 'sm' ? 0.72 : 0.9;
  return (
    <View style={[styles.docShadow, { transform: [{ scale }, { rotate: '-4deg' }] }]}>
      <View style={styles.pdfDoc}>
        <View style={styles.docFold} />
        <View style={styles.pdfLabelBar}>
          <Text style={styles.pdfLabelText}>PDF</Text>
        </View>
      </View>
    </View>
  );
}

export function WordMiniDoc({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }): React.JSX.Element {
  const scale = size === 'lg' ? 1.2 : size === 'sm' ? 0.72 : 0.9;
  return (
    <View style={[styles.wordWrap, { transform: [{ scale }] }]}>
      <View style={styles.wordPaper}>
        <View style={[styles.paperLine, { width: 22 }]} />
        <View style={[styles.paperLine, { width: 18 }]} />
        <View style={[styles.paperLine, { width: 22 }]} />
      </View>
      <View style={styles.wordFrontBadge}>
        <Text style={styles.wordFrontText}>W</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  appLogoImg: {
    borderRadius: 12,
    height: 44,
    marginRight: 10,
    width: 44,
  },
  docFold: {
    backgroundColor: '#FCA5A5',
    borderBottomLeftRadius: 6,
    height: 14,
    position: 'absolute',
    right: 0,
    top: 0,
    width: 14,
  },
  docShadow: {
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
  },
  heroImg: {
    height: 132,
    width: 196,
  },
  paperLine: {
    backgroundColor: '#93C5FD',
    borderRadius: 2,
    height: 3.5,
  },
  pdfDoc: {
    alignItems: 'center',
    backgroundColor: '#DB0001',
    borderRadius: 10,
    height: 58,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    width: 48,
  },
  pdfLabelBar: {
    alignItems: 'center',
    backgroundColor: '#B91C1C',
    paddingVertical: 4,
    width: '100%',
  },
  pdfLabelText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  rocketImg: {
    height: 64,
    marginLeft: 8,
    width: 66,
  },
  toolImg: {
    height: 98,
    width: 132,
  },
  toolImgWrap: {
    alignItems: 'center',
    height: 86,
    justifyContent: 'center',
    overflow: 'hidden',
    width: '100%',
  },
  wordFrontBadge: {
    alignItems: 'center',
    backgroundColor: '#144A9C',
    borderRadius: 8,
    elevation: 5,
    height: 36,
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 5,
    width: 32,
  },
  wordFrontText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '900',
  },
  wordPaper: {
    backgroundColor: '#FFFFFF',
    borderRadius: 9,
    elevation: 3,
    gap: 5,
    height: 54,
    paddingLeft: 16,
    paddingTop: 14,
    position: 'absolute',
    right: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
    width: 44,
  },
  wordWrap: {
    height: 58,
    justifyContent: 'center',
    width: 56,
  },
});
