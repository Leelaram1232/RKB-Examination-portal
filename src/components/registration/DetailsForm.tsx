import { useState, type ReactNode } from 'react';
import type { RegisterOptions } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { BOARDS, CLASSES, STATES, type Registration, type RegistrationForm } from './registration';

type Name = keyof Registration;

const SELECT = 'h-10 w-full rounded-md border border-input bg-white px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const two = (n: number | string) => String(n).padStart(2, '0');

/** Day, month and year by name: a date box shows the month first on some computers, and this date is also the password. */
function BirthDate({ form }: { form: RegistrationForm }) {
  const error = form.formState.errors.date_of_birth?.message;
  const [parts, setParts] = useState(() => {
    const [year = '', month = '', day = ''] = form.getValues('date_of_birth').split('-');
    return { day, month, year };
  });
  form.register('date_of_birth', { required: 'Choose the day, month and year' });

  const change = (part: Partial<typeof parts>) => {
    const next = { ...parts, ...part };
    setParts(next);
    const iso = `${next.year}-${next.month}-${next.day}`;
    // 31 February is not a date
    const real = next.day && next.month && next.year && new Date(`${iso}T00:00:00Z`).getUTCDate() === Number(next.day);
    form.setValue('date_of_birth', real ? iso : '', { shouldValidate: form.formState.isSubmitted });
  };
  const thisYear = new Date().getFullYear();
  const pick = (name: keyof typeof parts, label: string, options: [string, string][]) => (
    <select id={`dob-${name}`} aria-label={label} aria-invalid={!!error} className={SELECT} value={parts[name]} onChange={(e) => change({ [name]: e.target.value })}>
      <option value="">{label}</option>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  );

  return (
    <div role="group" aria-label="Date of birth" className="space-y-2">
      <Label htmlFor="dob-day">Date of birth</Label>
      <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
        {pick('day', 'Day', Array.from({ length: 31 }, (_, i) => [two(i + 1), String(i + 1)]))}
        {pick('month', 'Month', MONTHS.map((name, i) => [two(i + 1), name]))}
        {pick('year', 'Year', Array.from({ length: 60 }, (_, i) => [String(thisYear - 5 - i), String(thisYear - 5 - i)]))}
      </div>
      <p className={cn('text-sm', error ? 'text-destructive' : 'text-muted-foreground')}>{error || 'This is also your exam password, so check it.'}</p>
    </div>
  );
}

export function DetailsForm({ form, onNext }: { form: RegistrationForm; onNext: () => void }) {
  const { register, handleSubmit, formState: { errors } } = form;

  const field = (name: Name, label: string, control: (props: object) => ReactNode, rules: RegisterOptions<Registration, Name> = {}, hint?: string) => {
    const error = errors[name]?.message;
    return (
      <div className="space-y-2">
        <Label htmlFor={name}>{label}{!rules.required && <span className="font-normal text-muted-foreground"> (optional)</span>}</Label>
        {control({ id: name, 'aria-invalid': !!error, 'aria-describedby': error || hint ? `${name}-note` : undefined, ...register(name, rules) })}
        {(error || hint) && <p id={`${name}-note`} className={cn('text-sm', error ? 'text-destructive' : 'text-muted-foreground')}>{error || hint}</p>}
      </div>
    );
  };
  const text = (name: Name, label: string, rules?: RegisterOptions<Registration, Name>, attributes: React.ComponentProps<'input'> = {}, hint?: string) =>
    field(name, label, (props) => <Input {...attributes} {...props} />, rules, hint);
  const choice = (name: Name, label: string, options: string[]) =>
    field(name, label, (props) => (
      <select {...props} className={SELECT}>
        <option value="">Choose</option>
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
    ), { required: `Choose your ${label.toLowerCase()}` });

  const group = (title: string, fields: ReactNode) => (
    <fieldset>
      <legend className="text-lg font-semibold">{title}</legend>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">{fields}</div>
    </fieldset>
  );

  return (
    <form noValidate onSubmit={handleSubmit(onNext)} className="space-y-10">
      {group('Student', <>
        {text('full_name', 'Full name', { required: 'Enter your full name', validate: (v) => !!v.trim() || 'Enter your full name' }, { autoComplete: 'name' }, 'As it should be on your hall ticket.')}
        <BirthDate form={form} />
        {text('email', 'Email', { required: 'Enter your email', pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'This email address is not complete' } }, { type: 'email', autoComplete: 'email' }, 'Your login details and result are sent here.')}
        {text('mobile', 'Mobile number', { required: 'Enter your mobile number', pattern: { value: /^[6-9]\d{9}$/, message: 'Enter the 10 digits, without +91' } }, { type: 'tel', autoComplete: 'tel-national', maxLength: 10 })}
        {choice('gender', 'Gender', ['Male', 'Female', 'Other'])}
      </>)}

      {group('Studies', <>
        {choice('class', 'Class', CLASSES)}
        {choice('board', 'Board', BOARDS)}
        {text('school_name', 'School or college', { required: 'Enter your school or college' })}
        {text('academic_year', 'Academic year', {}, { placeholder: '2026-27' })}
        {text('percentage', 'Marks last year in %', { validate: (v) => !v || (Number(v) >= 0 && Number(v) <= 100) || 'Enter a number from 0 to 100' }, { type: 'number', step: '0.01', min: 0, max: 100 })}
      </>)}

      {group('Address', <>
        {choice('state', 'State', STATES)}
        {text('city', 'City or town', { required: 'Enter your city or town' })}
        {text('address', 'Street address', {}, { autoComplete: 'street-address' })}
        {text('pincode', 'PIN code', { pattern: { value: /^\d{6}$/, message: 'A PIN code has 6 digits' } }, { inputMode: 'numeric', maxLength: 6 })}
      </>)}

      <div className="flex justify-end"><Button type="submit" size="lg" className="w-full sm:w-auto">Next</Button></div>
    </form>
  );
}
