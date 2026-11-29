import React from 'react';
import { Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';

/**
 * Real 3D-rendered UI illustrations bundled from assets/ui/, with lightweight
 * mini-doc badges for ConversionSettings / ConversionComplete summary cards.
 */

export type MockupToolKind =
  | 'pdf-to-word'
  | 'ocr-scanner'
  | 'pdf-to-excel'
  | 'pdf-to-jpg'
  | 'pdf-to-pptx'
  | 'all-tools';

const TOOL_IMAGES: Record<MockupToolKind, ImageSourcePropType> = {
  'pdf-to-word': require('../../assets/ui/tool-pdf-word.jpg'),
  'ocr-scanner': require('../../assets/ui/tool-scan-ocr.jpg'),
  'pdf-to-excel': require('../../assets/ui/tool-pdf-excel.jpg'),
  'pdf-to-jpg': require('../../assets/ui/tool-pdf-jpg.jpg'),
  'pdf-to-pptx': require('../../assets/ui/tool-pdf-ppt.jpg'),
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
    borderRadius: 10,
    height: 38,
    marginRight: 10,
    width: 38,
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
    borderRadius: 16,
    height: 112,
    width: 158,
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
    borderRadius: 12,
    height: 50,
    marginLeft: 8,
    width: 54,
  },
  toolImg: {
    height: 62,
    width: 82,
  },
  toolImgWrap: {
    alignItems: 'center',
    height: 62,
    justifyContent: 'center',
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
