import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
  componentStack: string | null;
}

/**
 * Top-level error boundary so runtime render errors display diagnostics
 * instead of leaving a blank white screen.
 */
export default class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null, componentStack: null };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[ErrorBoundary] Uncaught render error:', error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? null });
  }

  private handleReset = (): void => {
    this.setState({ error: null, componentStack: null });
  };

  render(): React.ReactNode {
    const { error, componentStack } = this.state;
    if (!error) {
      return this.props.children;
    }

    return (
      <View style={styles.root}>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.subtitle}>
          An unexpected error occurred instead of rendering this screen.
        </Text>
        <ScrollView style={styles.box} contentContainerStyle={styles.boxContent}>
          <Text style={styles.errorText}>
            {error.name}: {error.message}
          </Text>
          {error.stack ? <Text style={styles.stackText}>{error.stack}</Text> : null}
          {componentStack ? <Text style={styles.stackText}>{componentStack}</Text> : null}
        </ScrollView>
        <TouchableOpacity onPress={this.handleReset} style={styles.button}>
          <Text style={styles.buttonText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    padding: 20,
    backgroundColor: '#FFF5F5',
    justifyContent: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#B91C1C',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    color: '#374151',
    marginBottom: 14,
  },
  box: {
    maxHeight: 320,
    backgroundColor: '#FFFFFF',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    borderRadius: 12,
    marginBottom: 16,
  },
  boxContent: {
    padding: 12,
  },
  errorText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#991B1B',
    marginBottom: 8,
  },
  stackText: {
    fontSize: 12,
    color: '#4B5563',
    fontFamily: 'monospace',
  },
  button: {
    backgroundColor: '#144A9C',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
