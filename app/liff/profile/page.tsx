import { getLiffApp } from '@/lib/verify-liff-token';
import { LiffIntakeForm } from '@/components/liff-intake-form';

export default function ProfileLiffPage() {
  return <LiffIntakeForm mode="profile" liffId={getLiffApp(true).id} />;
}
