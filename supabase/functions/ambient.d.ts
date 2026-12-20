// Editor-only type stub so the workspace Node TypeScript checker does not
// flag Deno HTTPS URL imports in Supabase Edge Functions.
// Deno / Supabase Edge Runtime resolves the real package during deployment.
declare module 'https://esm.sh/@supabase/supabase-js@2' {
  export function createClient(
    supabaseUrl: string,
    supabaseKey: string,
    options?: Record<string, unknown>,
  ): any;
}

declare const Deno: {
  env: {
    get(key: string): string | undefined;
  };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};
