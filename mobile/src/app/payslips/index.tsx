import { router } from 'expo-router';

import { ListRow, Rows, Screen, Txt } from '@/components/ui';
import { payslips, total } from '@/data/sample';
import { useMe } from '@/data/store';
import { fdate, inr, monthName } from '@/lib/format';

export default function Payslips() {
  const slips = payslips(useMe().id);
  return (
    <Screen>
      <Rows>{slips.map(p => <ListRow key={p.period} icon="rupee" title={monthName(p.period)} sub={`Paid ${fdate(p.paidOn)}`} right={<Txt v="strong" style={{ fontVariant: ['tabular-nums'] }}>{inr(total(p.earnings) - total(p.deductions))}</Txt>} onPress={() => router.push({ pathname: '/payslips/[period]', params: { period: p.period } })} />)}</Rows>
    </Screen>
  );
}
