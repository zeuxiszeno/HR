import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Field, Txt } from './ui';
import { useStore } from '@/data/store';
import { colors } from '@/theme';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Close" accessibilityRole="button" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(6,24,48,0.5)' }]} />
        <View accessibilityViewIsModal style={[s.sheet, { paddingBottom: 20 + bottom }]}>
          <Txt v="heading" accessibilityRole="header">{title}</Txt>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Refusing or asking for information needs a remark (PRD 7.13). */
export function RemarksSheet({ title, label, action, danger, onClose, onSubmit }: { title: string; label: string; action: string; danger?: boolean; onClose: () => void; onSubmit: () => void }) {
  const [text, setText] = useState('');
  return (
    <Sheet title={title} onClose={onClose}>
      <Field label={label} value={text} onChangeText={setText} multiline autoFocus help="The person who sent the request will see this." />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Cancel" kind="outline" style={{ flex: 1 }} onPress={onClose} />
        <Button label={action} kind={danger ? 'danger' : 'primary'} style={{ flex: 1 }} disabled={!text.trim()} onPress={onSubmit} />
      </View>
    </Sheet>
  );
}

export function Toast() {
  const { toast, clearToast } = useStore();
  const { bottom } = useSafeAreaInsets();
  if (!toast) return null;
  return (
    <View pointerEvents="box-none" style={[s.toastWrap, { bottom: bottom + 84 }]}>
      <View key={toast.key} accessibilityLiveRegion="polite" role="status" style={s.toast}>
        <Txt color="#FFFFFF" style={{ flex: 1 }} onPress={clearToast}>{toast.text}</Txt>
        {toast.undo && <Pressable accessibilityRole="button" hitSlop={14} onPress={() => { toast.undo?.(); clearToast(); }}><Txt v="strong" color="#A9CBF5">Undo</Txt></Pressable>}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 16, width: '100%', maxWidth: 640, alignSelf: 'center' },
  toastWrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 16, width: '100%', maxWidth: 480, minHeight: 50, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 14, backgroundColor: colors.navyDeep },
});
