import { redirect } from 'next/navigation';

/** Short approval link: the same one-time page as /approve/[token]. */
export default async function ShortApprovalLink({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  redirect(`/approve/${encodeURIComponent(token)}`);
}
