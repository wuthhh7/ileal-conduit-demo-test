import { getLiffApp } from '@/lib/verify-liff-token';
import { LiffIntakeForm } from '@/components/liff-intake-form';

export default function SymptomLiffPage() {
  return (
    <LiffIntakeForm
      mode="report"
      liffId={getLiffApp(false).id}
      profileUrl={getLiffApp(true).url}
    />
  );
}
