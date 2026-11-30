import { loadEnv } from 'vite'
const env = loadEnv('development', process.cwd(), '')
let failures = 0
const missing = value => !value || /^(YOUR_|PASTE_|<)/i.test(value)
const report = (name, ok, advice) => { console.log(`${ok ? 'OK' : 'NEEDS SETUP'}: ${name}${ok ? '' : ' - ' + advice}`); if (!ok) failures++ }
let validUrl = false
try { const url = new URL(env.VITE_SUPABASE_URL); validUrl = url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)) } catch { /* Unset/invalid URL. */ }
report('Supabase project URL', validUrl, 'Paste the project URL into VITE_SUPABASE_URL in .env.local.')
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY
let privateKey = key?.startsWith('sb_secret_') || false
if (key?.startsWith('eyJ')) { try { privateKey ||= JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'service_role' } catch { /* Checked below. */ } }
report('Supabase public key', !missing(key) && !privateKey, privateKey ? 'Use the publishable key, never a secret/service-role key.' : 'Paste the publishable key into VITE_SUPABASE_PUBLISHABLE_KEY.')
report('Groq API key', !missing(env.GROQ_API_KEY), 'Create a GroqCloud API key and paste it into GROQ_API_KEY.')
report('Gemini API key', !missing(env.GEMINI_API_KEY), 'Create a Google AI Studio API key and paste it into GEMINI_API_KEY.')
const origins = (env.ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean)
report('Allowed app origins', origins.length > 0 && origins.every(origin => {try {const url=new URL(origin);return url.origin === origin && ['http:','https:'].includes(url.protocol)} catch {return false}}), 'Use exact origins separated by commas, such as http://localhost:5173.')
const exposedSecrets = Object.keys(env).filter(key => key.startsWith('VITE_') && /GROQ|GEMINI|SERVICE_ROLE|SECRET/i.test(key) && env[key])
report('Server secrets excluded from browser settings', exposedSecrets.length === 0, 'Remove secret values from VITE_-prefixed variables.')
if ((process.argv.includes('--preflight') || process.argv.includes('--live')) && validUrl) {
  for (const origin of origins) {
    for (const name of ['psykie-ai', 'psykie-research']) {
      try {
        const response = await fetch(env.VITE_SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/' + name, {
          method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,apikey,x-client-info,content-type' }, signal: AbortSignal.timeout(15000),
        })
        const methods = (response.headers.get('access-control-allow-methods') || '').toUpperCase().split(',').map(value => value.trim())
        const allowedHeaders = (response.headers.get('access-control-allow-headers') || '').toLowerCase().split(',').map(value => value.trim())
        const ok = response.ok && response.headers.get('access-control-allow-origin') === origin && methods.includes('POST') && ['authorization','apikey','x-client-info','content-type'].every(header => allowedHeaders.includes(header))
        report(`${name} preflight from ${origin}`, ok, response.status === 404 ? 'Function not deployed. Deploy it to this Supabase project; changing frontend CORS cannot fix a missing function.' : `HTTP ${response.status}. Set ALLOWED_ORIGINS in Supabase Edge Function secrets to include this exact origin, and deploy the function with verify_jwt=false.`)
      } catch { report(`${name} preflight from ${origin}`, false, 'Could not reach the function. Check the project URL and network connection.') }
    }
  }
}
if (process.argv.includes('--live') && !failures) {
  for (const service of [
    { name: 'Supabase public API', url: env.VITE_SUPABASE_URL.replace(/\/$/,'')+'/auth/v1/settings', headers: {apikey:key} },
    { name: 'Groq API key', url: 'https://api.groq.com/openai/v1/models', headers: {Authorization:'Bearer '+env.GROQ_API_KEY} },
    { name: 'Gemini API key', url: 'https://generativelanguage.googleapis.com/v1beta/models?key='+encodeURIComponent(env.GEMINI_API_KEY), headers: {} },
  ]) {
    try { const response = await fetch(service.url,{headers:service.headers,signal:AbortSignal.timeout(15000)});report(service.name,response.ok,'Request returned HTTP '+response.status+'. Check the corresponding key/account.') }
    catch { report(service.name,false,'Could not reach the service. Check network access and configuration.') }
  }
}
console.log('\nNo key values were printed. This check does not deploy functions, apply migrations, or verify social provider setup.')
console.log('Model names and API keys do not prove provider quota or billing status. Confirm current model access and usage limits in each provider console.')
if (!process.argv.includes('--live')) console.log('After filling the values, optional credential check: npm run setup:check -- --live (no AI generation).')
process.exitCode = failures ? 1 : 0
