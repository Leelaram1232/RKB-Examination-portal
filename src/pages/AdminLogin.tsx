import { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useToast } from '@/hooks/use-toast';
import { FirstPassword } from '@/components/admin/FirstPassword';
import { OpenInApp } from '@/components/admin/OpenInApp';
import { DeskScene } from '@/components/motion/DeskScene';
import { Logo } from '@/components/Logo';
import { useAuth } from '@/contexts/AuthContext';
import { callServer } from '@/lib/supabase';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

type LoginFormData = z.infer<typeof loginSchema>;

const AdminLogin = () => {
  const navigate = useNavigate();
  const from = useLocation().state?.from;
  const wanted = from ? from.pathname + from.search : '/admin/dashboard';
  const { toast } = useToast();
  const { user, isLoading, signIn, isAdmin, userRole, refreshRole } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [isNew, setIsNew] = useState(false); // invited, with the first password

  const form = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const id = user?.id;
  useEffect(() => {
    if (!id) setIsNew(false);
    if (!isLoading && id) {
      if (isAdmin) {
        navigate(wanted, { replace: true });
      } else if (userRole === 'student') {
        let here = true;
        callServer<{ pending?: boolean }>('manage-admins', { action: 'me' }).catch(() => null).then((me) => {
          if (!here) return;
          setIsNew(!!me?.pending);
          setAccessDenied(!me?.pending);
        });
        return () => { here = false; };
      }
    }
  }, [id, isLoading, isAdmin, userRole, navigate, wanted]);

  const handleLogin = async (data: LoginFormData) => {
    setIsSubmitting(true);
    setAccessDenied(false);
    
    const { error } = await signIn(data.email, data.password);
    
    if (error) {
      toast({
        title: 'Login Failed',
        description: error.message || 'Invalid email or password',
        variant: 'destructive',
      });
      setIsSubmitting(false);
      return;
    }

    // Wait a moment for role to be fetched
    await new Promise(resolve => setTimeout(resolve, 500));
    await refreshRole();
    
    setIsSubmitting(false);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
    <OpenInApp />
    <div className="mx-auto flex min-h-[85vh] max-w-5xl items-center justify-center gap-12 p-4">
      <DeskScene className="hidden h-[24rem] min-w-0 flex-1 md:block" />
      <main className="w-full max-w-sm shrink-0 rounded-md border bg-card p-6 sm:p-8">
        <Logo className="mb-5 h-12 w-12" />
        <h1 className="mb-6 text-2xl font-semibold">{isNew ? 'Choose your password' : 'Staff login'}</h1>
          {accessDenied && (
            <Alert variant="destructive" className="mb-6">
              <AlertDescription>This account is not a staff account.</AlertDescription>
            </Alert>
          )}

          {isNew && user?.email ? <FirstPassword email={user.email} /> : <Form {...form}>
            <form onSubmit={form.handleSubmit(handleLogin)} className="space-y-4">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Input
                          type="email"
                          autoComplete="username"
                          {...field}
                        />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Input
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          className="pr-10"
                          {...field}
                        />
                        <button
                          type="button"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 top-3 text-muted-foreground hover:text-foreground"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? 'Please wait...' : 'Log in'}
              </Button>
            </form>
          </Form>}

        <a href="/" className="mt-6 inline-block text-sm text-muted-foreground underline underline-offset-4">Back to the website</a>
      </main>
    </div>
    </div>
  );
};

export default AdminLogin;
