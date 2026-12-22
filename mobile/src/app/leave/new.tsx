import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Month } from '@/components/month';
import { Banner, Button, Card, Choices, Chip, Field, Rows, Screen, Section, Txt } from '@/components/ui';
import { byId, countDays, holidayOn, isOff, leaveType, leaveTypes, type LeaveTypeId, type LeaveUnit } from '@/data/sample';
import { useMe, useStore } from '@/data/store';
import { addDays, days, frange, today } from '@/lib/format';
import { colors, tones } from '@/theme';

const unitLabel: Record<LeaveUnit, string> = { full: 'Full day', first_half: 'First half', second_half: 'Second half' };

export default function NewLeave() {
  const { applyLeave, available, leaves, say } = useStore();
  const manager = byId(useMe().manager)?.name;
  const [type, setType] = useState<LeaveTypeId>('cl');
  const [from, setFrom] = useState<string>();
  const [to, setTo] = useState<string>();
  const [unit, setUnit] = useState<LeaveUnit>('full');
  const [month, setMonth] = useState(today().slice(0, 7));
  const [reason, setReason] = useState('');
  const [document, setDocument] = useState<string>();

  const t = leaveType(type);
  const single = !!from && from === to;
  const pickType = (id: LeaveTypeId) => { setType(id); if (!leaveType(id).halfDay) setUnit('full'); };
  // First tap starts the range, second ends it, third starts again.
  const pickDay = (d: string) => {
    if (from && to && from === to && d > from) setTo(d); else { setFrom(d); setTo(d); }
    if (from && d > from) setUnit('full');
  };

  const n = from && to ? countDays(type, from, to, single ? unit : 'full') : 0;
  const balance = available(type);
  const after = balance ? balance.free - n : null;
  const needsDoc = !!t.docAfter && n > t.docAfter;
  const clash = from && to ? leaves.find(l => ['to_approve', 'second', 'approved'].includes(l.state) && l.from <= to && l.to >= from) : undefined;
  const problem = !from || !to ? null
    : n === 0 ? 'These days are already off. Pick a working day.'
    : clash ? `You already have ${leaveType(clash.type).name} for ${frange(clash.from, clash.to)}.`
    : after !== null && after < 0 ? `You have ${days(Math.max(0, balance!.free))} of ${t.name} free, and this needs ${days(n)}.`
    : null;
  const ready = !!from && !!to && !problem && !!reason.trim() && (!needsDoc || !!document);

  const submit = () => {
    applyLeave({ type, from: from!, to: to!, unit: single ? unit : 'full', days: n, reason: reason.trim(), submitted: today(), document });
    router.back();
    say(`Leave request sent to ${manager}`);
  };

  return (
    <Screen footer={<Button label="Submit request" style={{ flex: 1 }} disabled={!ready} onPress={submit} />}>
      <Section title="Type">
        <Rows>
          {leaveTypes.map(x => {
            const on = x.id === type;
            const b = available(x.id);
            return (
              <Pressable key={x.id} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => pickType(x.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 52, backgroundColor: on ? colors.navySoft : colors.surface }}>
                <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: on ? 6 : 1.5, borderColor: on ? colors.navy : colors.muted }} />
                <Txt v={on ? 'strong' : 'body'} style={{ flex: 1 }}>{x.name}</Txt>
                {b && <Txt color={colors.muted}>{b.free} free</Txt>}
              </Pressable>
            );
          })}
        </Rows>
        <Txt v="small" color={colors.muted}>{t.hint}</Txt>
      </Section>

      <Section title={from && to ? frange(from, to) : 'Dates'} action={n > 0 ? <Chip label={days(n)} tone="info" /> : undefined}>
        <Card style={{ gap: 12 }}>
          <Month month={month} onMonth={setMonth} from={from} to={to} onDay={pickDay} muted={isOff} disabled={d => d < addDays(today(), -30)}
            mark={d => (holidayOn(d) ? { color: tones.warning.solid, label: holidayOn(d)!.name } : undefined)} />
          {single && t.halfDay
            ? <Choices label="Full or half day" value={unit} onChange={setUnit} options={(Object.keys(unitLabel) as LeaveUnit[]).map(key => ({ key, label: unitLabel[key] }))} />
            : <Txt v="small" color={colors.muted}>{from ? 'Tap a day to start again.' : 'Tap the first day, then the last day.'}</Txt>}
        </Card>
      </Section>

      <Field label="Reason" value={reason} onChangeText={setReason} multiline />
      {needsDoc && (document
        ? <Banner tone="success" icon="clip">{document} attached</Banner>
        : <Button label="Add medical certificate" kind="outline" icon="camera" onPress={() => setDocument('medical-certificate.jpg')} />)}

      {problem ? <Banner tone="danger" icon="alert">{problem}</Banner> : n > 0 && (
        <Banner icon="info">
          <Txt v="strong" color={tones.info.fg}>{days(n)}{after !== null ? `, ${after} left after` : ', unpaid'}</Txt>
          <Txt color={tones.info.fg}>Goes to {manager}{n >= 2 ? ', then HR' : ''}</Txt>
        </Banner>
      )}
    </Screen>
  );
}
