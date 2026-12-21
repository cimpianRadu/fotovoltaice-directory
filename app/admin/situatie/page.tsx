import { redirect } from 'next/navigation';

// „Situația cererilor” s-a mutat în „Toate cererile” pe 8 dec 2026 (coloana
// „Ce a zis clientul” + filtrul „Semnal”). Linkurile vechi duc acolo.
export default function SituatiePage() {
  redirect('/admin/cereri?semnal=orice');
}
