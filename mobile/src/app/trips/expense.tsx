import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Choices, Field, Screen, Txt } from '@/components/ui';
import { expenseLimits, trips, type ExpenseKind } from '@/data/sample';
import { useStore } from '@/data/store';
import { inr, today } from '@/lib/format';

export default function NewExpense() {
  const { addExpense, say } = useStore();
  const [kind, setKind] = useState<ExpenseKind>('Food');
  const [amount, setAmount] = useState('');
  const [name, setName] = useState('');
  const [receipt, setReceipt] = useState(false);
  const n = Number(amount);
  const limit = expenseLimits[kind];
  const save = () => { addExpense({ trip: trips[0].id, date: today(), kind, name: name.trim(), amount: n, receipt }); router.back(); say(`${inr(n)} added to ${trips[0].name}`); };
  return (
    <Screen footer={<Button label="Save expense" style={{ flex: 1 }} disabled={!(n > 0) || !name.trim()} onPress={save} />}>
      <Field label="Amount in rupees" value={amount} onChangeText={t => setAmount(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" placeholder="0" autoFocus />
      <View style={{ gap: 8 }}>
        <Txt v="label">Type</Txt>
        <Choices label="Type" value={kind} onChange={setKind} options={(['Food', 'Transport', 'Stay', 'Local'] as const).map(k => ({ key: k, label: k }))} />
      </View>
      {!!limit && n > limit && <Banner tone="warning" icon="alert">{`Over the ${inr(limit)} daily limit for ${kind.toLowerCase()}. You can still save it.`}</Banner>}
      <Field label="What was it for?" value={name} onChangeText={setName} />
      {receipt ? <Banner tone="success" icon="clip">Receipt attached</Banner> : <Button label="Add receipt photo" icon="camera" kind="outline" onPress={() => setReceipt(true)} />}
    </Screen>
  );
}
