import { PublicLayout } from '@/components/layout/PublicLayout';
import { CENTRE } from '@/lib/centre';

const RefundPolicy = () => (
  <PublicLayout>
    <article className="mx-auto max-w-3xl space-y-4 px-4 py-10 text-[0.95rem] leading-relaxed sm:py-14">
      <h1 className="mb-6 text-3xl font-semibold">Cancellation and refunds</h1>
      <p>This policy is for the exam fees paid to {CENTRE.name} on this website.</p>

      <h2 className="pt-4 text-lg font-semibold">Cancelling a registration</h2>
      <p>A registration can be cancelled only if you ask immediately after paying.</p>

      <h2 className="pt-4 text-lg font-semibold">Problems with an exam</h2>
      <p>
        If an exam was not as described on this website, tell us on the same day. We look into it and take a decision. You can claim a refund of your payment
        when we are not able to provide the exam.
      </p>

      <h2 className="pt-4 text-lg font-semibold">Refund time</h2>
      <p>An approved refund is processed in 1 to 2 days.</p>

      <h2 className="pt-4 text-lg font-semibold">Contact</h2>
      <p>Write to {CENTRE.email} or call {CENTRE.phone}. Please give your registration number.</p>
    </article>
  </PublicLayout>
);

export default RefundPolicy;
