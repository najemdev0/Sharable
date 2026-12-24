import { redirect } from 'next/navigation';

export default function DeactivateAccountPage() {
  redirect('/settings/delete-account');
}
