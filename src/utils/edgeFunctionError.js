/**
 * Distinguish Supabase Edge Function error classes (FunctionsHttpError,
 * FunctionsRelayError, FunctionsFetchError) into clear, safe user messages.
 *
 * @param {unknown} error
 * @param {string} functionName
 * @returns {Promise<string>}
 */
export async function formatEdgeFunctionError(error, functionName) {
  if (!error) return `Unable to invoke ${functionName}.`;

  const errName = String(error.name ?? '');
  const rawMsg = String(error.message ?? '');

  // 1. FunctionsHttpError: Edge Function executed and returned non-2xx JSON/text
  if (errName === 'FunctionsHttpError' || (error.context && typeof error.context.json === 'function')) {
    const status = error.context?.status ? ` (HTTP ${error.context.status})` : '';
    try {
      const parsed = await error.context.json();
      if (parsed?.error) {
        return `${parsed.error}${status}`;
      }
    } catch {
      // Ignore non-JSON error body
    }
    return `Edge Function "${functionName}" returned an error${status}.`;
  }

  // 2. FunctionsRelayError: Supabase Edge Gateway / Relay error (e.g., JWT gateway reject)
  if (errName === 'FunctionsRelayError') {
    return `Supabase gateway rejected "${functionName}": ${rawMsg || 'Relay error'}.`;
  }

  // 3. FunctionsFetchError: Network failure, CORS preflight block, or undeployed 404
  if (errName === 'FunctionsFetchError' || rawMsg.includes('Failed to send a request to the Edge Function')) {
    return `Network/CORS error reaching "${functionName}". Confirm the function is deployed on Supabase (lsxhooeuqvumyjahclpu) and ALLOWED_ORIGIN includes this site.`;
  }

  return rawMsg || `Unable to invoke "${functionName}".`;
}
