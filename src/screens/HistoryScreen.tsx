// HistoryScreen — conversion history from the store: date / type / size,
// Open / Share / Delete / Rename. Rename uses an in-app TextInput modal
// (Alert.prompt is iOS-only, so Android gets a real dialog). Clear All
// asks for confirmation first.
import React, { useState } from 'react';
import { FlatList, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useHistory } from '../store/AppContext';
import EmptyState from '../components/EmptyState';
import FileRow from '../components/FileRow';
import * as fileManager from '../services/fileManager';
import { formatSize } from './FilePickerScreen';
import { historyItemToFile } from '../types';
import { showAlert, showConfirm } from '../utils/dialog';

type Props = { navigation: any };

export default function HistoryScreen({ navigation }: Props) {
  const { colors, spacing } = useTheme();
  const historyStore: any = useHistory?.() ?? {};
  const history: any[] = historyStore.history ?? historyStore.items ?? [];
  const [renameTarget, setRenameTarget] = useState<any | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const dateLabel = (item: any) => {
    const d = item.date ?? item.createdAt;
    if (!d) return '';
    const date = d instanceof Date ? d : new Date(typeof d === 'number' ? d : String(d));
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const openItem = async (item: any) => {
    const file = historyItemToFile(item);
    try {
      const open = (fileManager as any).openFile;
      if (typeof open === 'function') {
        const res = await open(file.uri, file.name);
        if (res === 'preview-docx' && typeof fileManager.saveToDownloads === 'function') {
          await fileManager.saveToDownloads(file.uri, file.name);
        }
      } else {
        showAlert('Cannot open', 'No file opener is available in this build.');
      }
    } catch (e: any) {
      showAlert('Could not open file', e?.message ?? 'The file may have been moved or deleted.');
    }
  };
  const shareItem = async (item: any) => {
    const file = historyItemToFile(item);
    try {
      const share = (fileManager as any).shareFile;
      if (typeof share === 'function') {
        const res = await share(file.uri, file.name);
        if (res === 'unsupported') {
          await fileManager.saveToDownloads(file.uri, file.name);
        }
      } else {
        showAlert('Cannot share', 'Sharing is not available in this build.');
      }
    } catch (e: any) {
      showAlert('Could not share file', e?.message ?? 'Please try again.');
    }
  };
  const deleteItem = async (item: any) => {
    const file = historyItemToFile(item);
    const confirmed = await showConfirm(
      'Delete?',
      `"${file.name}" will be removed from history and storage.`,
      { confirmText: 'Delete', destructive: true },
    );
    if (!confirmed) return;
    try {
      const remove = historyStore.removeItem ?? historyStore.removeHistory ?? historyStore.deleteItem;
      if (typeof remove === 'function') await remove(item.id);
      const del = (fileManager as any).deleteFile;
      if (typeof del === 'function' && file.uri) await del(file.uri);
    } catch (e: any) {
      showAlert('Could not delete', e?.message ?? 'Please try again.');
    }
  };
  const confirmRename = async () => {
    const name = renameValue.trim();
    if (!name || !renameTarget) { setRenameTarget(null); return; }
    if (/[/\\:*?"<>|]/.test(name)) { showAlert('Invalid name', 'The name cannot contain / \\ : * ? " < > |'); return; }
    try {
      const targetUri = historyItemToFile(renameTarget).uri;
      let newUri: string | undefined;
      const fmRename = (fileManager as any).renameFile;
      if (typeof fmRename === 'function' && targetUri) {
        newUri = await fmRename(targetUri, name);
      }
      const rename = historyStore.renameItem ?? historyStore.renameHistory ?? historyStore.rename;
      if (typeof rename === 'function') await rename(renameTarget.id, name, newUri);
    } catch (e: any) {
      showAlert('Could not rename', e?.message ?? 'Please try again.');
    } finally { setRenameTarget(null); }
  };
  const clearAll = async () => {
    if (history.length === 0) return;
    const confirmed = await showConfirm(
      'Clear all history?',
      'This removes every history entry. Converted files already saved on your device are not deleted by this.',
      { confirmText: 'Clear all', destructive: true },
    );
    if (!confirmed) return;
    try {
      const clear = historyStore.clearAll ?? historyStore.clearHistory ?? historyStore.clear;
      if (typeof clear === 'function') await clear();
    } catch (e: any) {
      showAlert('Could not clear history', e?.message ?? 'Please try again.');
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, padding: spacing?.md ?? 16 }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.onBackground }]}>Conversion history</Text>
        {history.length > 0 && (
          <TouchableOpacity
            onPress={clearAll}
            style={[styles.clearBtn, { backgroundColor: colors.errorContainer }]}
            accessibilityLabel="Clear all history">
            <Ionicons name="trash-outline" size={16} color={colors.error} />
            <Text style={{ color: colors.error, fontWeight: '700', fontSize: 13 }}>Clear all</Text>
          </TouchableOpacity>
        )}
      </View>

      {history.length === 0 ? (
        <EmptyState
          icon="time-outline"
          title="No history yet"
          message="Converted files will show up here with their date, type and size."
          actionLabel="Convert a PDF"
          onActionPress={() => navigation.navigate('FilePicker', { tool: 'pdf-to-word' })}
        />
      ) : (
        <FlatList
          data={history}
          keyExtractor={(item: any, index: number) => {
            const file = historyItemToFile(item);
            return String(item?.id ?? (file.uri || file.name || index));
          }}
          renderItem={({ item }: any) => {
            const file = historyItemToFile(item);
            return (
              <FileRow
                file={file}
                subtitle={`${dateLabel(item)} · ${item.type ?? item.tool ?? 'Converted'} · ${formatSize(file.size)}`}
                onOpen={() => openItem(item)}
                onShare={() => shareItem(item)}
                onDelete={() => deleteItem(item)}
                onRename={() => { setRenameTarget(item); setRenameValue(file.name); }}
              />
            );
          }}
        />
      )}

      <Modal visible={renameTarget != null} transparent animationType="fade" onRequestClose={() => setRenameTarget(null)}>
        <View style={styles.modalWrap}>
          <View style={[styles.modal, { backgroundColor: colors.surface }]}>
            <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Rename file</Text>
            <TextInput
              value={renameValue}
              onChangeText={setRenameValue}
              autoFocus
              placeholder="File name"
              placeholderTextColor={colors.onSurfaceVariant}
              style={[styles.input, { backgroundColor: colors.background, color: colors.onSurface, borderColor: colors.border }]}
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity onPress={() => setRenameTarget(null)} style={styles.modalBtn}>
                <Text style={{ color: colors.onSurfaceVariant, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={confirmRename} style={[styles.modalPrimaryBtn, { backgroundColor: colors.primary }]}>
                <Text style={{ color: colors.onPrimary, fontWeight: '700' }}>Rename</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  title: { fontSize: 24, fontWeight: '800' },
  clearBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  modalWrap: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  modal: { width: '100%', borderRadius: 22, padding: 22 },
  modalTitle: { fontSize: 19, fontWeight: '800', marginBottom: 14, textAlign: 'center' },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginTop: 18, gap: 10 },
  modalBtn: { paddingHorizontal: 14, paddingVertical: 10 },
  modalPrimaryBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999 },
});
