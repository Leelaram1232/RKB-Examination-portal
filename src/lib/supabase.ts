import { supabase } from '../integrations/supabase/client';

export { supabase };

/** Calls a server function. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function invokeExternalFunction<T = any>(functionName: string, body: any) {
  return await supabase.functions.invoke<T>(functionName, { body });
}

/** Calls a server function and gives its reply, or throws an Error with the server's own reason. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function callServer<T = any>(functionName: string, body: object, fallback = 'Something went wrong. Please try again.'): Promise<T> {
  const { data, error } = await supabase.functions.invoke(functionName, { body });
  if (error) {
    // A refusal carries its reason inside the reply. Without a reply the server was not reached.
    const response = (error as { context?: Response }).context;
    const reply = await response?.json?.().catch(() => null);
    throw new Error(reply?.error || (response?.status ? fallback : 'The server could not be reached. Check your internet and try again.'));
  }
  if (data?.success === false) throw new Error(data.error || fallback);
  return data as T;
}
