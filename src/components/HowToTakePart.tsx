import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, IndianRupee, Laptop, Ticket } from 'lucide-react';
import { Scene3D } from '@/components/motion/Scene3D';
import { calm } from '@/lib/motion';
import { cn } from '@/lib/utils';

const load = () => import('@/three/journey');
const EVERY_MS = 4200;

const steps = [
  ['Register', 'Fill in your details and upload a photo if the exam asks for it.'],
  ['Pay the fee', 'Free exams skip this. RKB students get their student price automatically.'],
  ['Check your email', 'We send your login details and hall ticket once you are approved.'],
  ['Write the exam', 'Open this page at the exam time on a laptop or desktop with a camera.'],
];

/** The thing of the step as a still picture, for weak devices. */
const Still = ({ step }: { step: number }) => {
  const Icon = [ClipboardList, IndianRupee, Ticket, Laptop][step];
  return (
    <div className="flex h-full items-center justify-center" aria-hidden="true">
      <div className="flex aspect-square h-4/5 items-center justify-center rounded-full border-2 border-gold bg-card"><Icon key={step} className="late h-1/3 w-1/3" strokeWidth={1.3} /></div>
    </div>
  );
};

/** The four steps, and the thing that belongs to each. They go on by themselves until somebody picks one. */
export function HowToTakePart() {
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState(false);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLElement>(null);
  const props = useMemo(() => ({ step }), [step]);

  useEffect(() => {
    const eye = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 });
    if (box.current) eye.observe(box.current);
    return () => eye.disconnect();
  }, []);
  const runs = seen && !picked && !calm();
  useEffect(() => {
    if (!runs) return;
    const timer = setTimeout(() => setStep((s) => (s + 1) % steps.length), EVERY_MS);
    return () => clearTimeout(timer);
  }, [runs, step]);
  const pick = (i: number) => { setPicked(true); setStep(i); };

  return (
    <section ref={box} aria-labelledby="how" className="mt-14 md:mt-20">
      <h2 id="how" className="text-2xl font-semibold">How to take part</h2>
      <div className="mt-4 grid items-center gap-x-10 gap-y-2 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <ol className="order-2 space-y-1 md:order-1">
          {steps.map(([title, text], i) => (
            <li key={title}>
              <button
                type="button"
                onClick={() => pick(i)}
                onMouseEnter={() => pick(i)}
                aria-current={i === step ? 'step' : undefined}
                className={cn('relative grid w-full grid-cols-[2.75rem_1fr] overflow-hidden rounded-md px-3 py-3 text-left transition-colors duration-300', i === step ? 'bg-card shadow-sm' : 'hover:bg-card/60')}
              >
                <span className={cn('flex h-7 w-7 items-center justify-center rounded-full border-2 border-gold text-sm font-semibold transition-colors duration-300', i === step ? 'bg-gold' : 'bg-background')}>{i + 1}</span>
                <span>
                  <span className="block font-medium">{title}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{text}</span>
                </span>
                {i === step && runs && <span className="step-time absolute inset-x-0 bottom-0 h-0.5 bg-gold" style={{ animationDuration: `${EVERY_MS}ms` }} />}
              </button>
            </li>
          ))}
        </ol>
        <Scene3D load={load} props={props} simple={<Still step={step} />} className="order-1 h-52 sm:h-80 md:order-2 md:h-[24rem]" />
      </div>
    </section>
  );
}
