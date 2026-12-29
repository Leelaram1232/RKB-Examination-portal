import type { Category, Direction } from '@/lib/proctorRules';
import { WatchFigure } from './WatchFigure';

export interface Notice { category: Category; message: string; where?: Direction }

/** The reminder over the exam. It follows the student: the head turns with them, the line fills up, and it says so when all is well again. */
export const WatchNotice = ({ notice, where, near, solved }: { notice: Notice; where?: Direction; near?: number; solved: boolean }) => (
  <div role="alert" className={`exam-notice fixed left-1/2 top-20 z-[60] w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-lg border-2 bg-card shadow-lg ${solved ? 'border-success' : 'border-warning'}`}>
    <div className="flex items-center gap-4 px-4 py-3">
      <WatchFigure category={notice.category} where={where ?? notice.where} solved={solved} />
      <div className="min-w-0 text-sm">
        <p className="text-base font-semibold">{solved ? 'Good. Go on with your exam.' : notice.message}</p>
        {!solved && <p className="mt-0.5 text-muted-foreground">{near === undefined ? 'This does not count yet. If it goes on, you get a warning.' : 'You get a warning when the line is full.'}</p>}
      </div>
    </div>
    {!solved && near !== undefined && <div className="h-1.5 bg-muted"><div className="h-full origin-left bg-destructive transition-transform duration-700 ease-linear" style={{ transform: `scaleX(${near})` }} /></div>}
  </div>
);
