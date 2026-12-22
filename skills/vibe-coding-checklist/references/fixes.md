# Fixes

Each one is the person’s request to you. They are the same prompts the free check at vibecoderschecklist.com gives.

## A secret key in the code or the public JavaScript

Secret keys are visible in my app’s public JavaScript. 1) Find every place in my code that uses a secret key in the browser. 2) Move each call that needs a secret into a server-side function (an API route or edge function) so the browser never sees the key. 3) Remind me to rotate each exposed key in its provider’s dashboard, because removing it from the code doesn’t un-leak it.

## A secret setting with a public prefix

A secret setting in my app is named with a public prefix (VITE_, NEXT_PUBLIC_, REACT_APP_ or similar), so my build copies it into the JavaScript every visitor downloads. 1) List every variable with a public prefix in my .env files and my hosting settings, and tell me which ones are secrets. 2) For each secret: rename it without the prefix, move the code that uses it into a server function, and have the browser call that function instead. 3) Remind me to change each secret’s value at its provider, because the old value is already public.

## A Supabase secret key in the browser

My Supabase secret key (a service_role key or an sb_secret_ key) is in my app’s public JavaScript. 1) Find every place in my front-end code that uses it. Move each of those calls into a Supabase Edge Function that checks who the signed-in user is before doing anything, and make the browser use only the publishable (anon) key. 2) Tell me how to stop the leaked key working. If it’s an sb_secret_ key: create a new secret key in Project Settings › API Keys, update my edge functions and server code, then delete the old one. If it’s the legacy service_role key: switch my project to the new API keys and turn the legacy keys off. Warn me before any step that would sign my users out. 3) Then help me look for rows, users or files I didn’t create, in case someone used the key before I turned it off.

## A Google key with no limits

My Google API key is in my public code. Firebase and Maps keys are meant to be public, but they must be restricted. Walk me through restricting it in Google Cloud Console to my website’s domains and only the APIs my app uses, and make sure the Generative Language (Gemini) API isn’t allowed on this key. If my app calls Gemini, move that call into a server function with its own key.

## A payment provider’s test secret key

A test-mode secret key from my payment provider is in my app’s public JavaScript. 1) Move every call that uses a secret key, test or live, into a server function (an API route or edge function), so the browser only ever has the publishable key. 2) Remind me to roll the test key in my provider’s dashboard. 3) Check my live secret key isn’t set up the same way, so it doesn’t end up in my public code when I switch to live.

## An automation’s webhook address in the browser

My app’s public JavaScript contains the webhook address of my automation (Make, Zapier, n8n or Pipedream). 1) Move the call into a server function (an API route or a Supabase Edge Function) so the browser never sees the address. 2) In that function, check the input and limit how often one visitor can call it. 3) Make the automation check a secret the browser never has: Make: add an API key to the webhook; n8n: Header Auth on the Webhook node; Pipedream: a bearer token on the trigger; Zapier has no built-in check, so add a filter step on a secret field. 4) Then create a new webhook address and turn the old one off, because the old one has been public.

## An env file that got out

My .env file is publicly downloadable from my website. 1) List every key and secret in my .env files so I can rotate each one in its provider’s dashboard right now. If I use dotenvx, make a new key pair too. 2) Make sure .env files are never inside the folder my host publishes. 3) Add .env* to .gitignore and block every path starting with a dot from being served.

## Supabase tables and policies

My app uses Supabase. For every table, check that Row Level Security is enabled and that the policies only let users read and change their own rows. List any table without RLS, or with a policy that allows everyone, and write the SQL to fix each one. Then write a test with two accounts: signed in as the first, try to read, change and delete the second one’s rows, and expect each to be refused.

## Firebase rules

My app uses Firebase. Check my Firestore and Storage security rules. Make sure nothing allows read or write for everyone (if true) and that users can only reach their own documents. Show me the corrected rules. Then write a test with two accounts: signed in as the first, try to read, change and delete the second one’s documents and files, and expect each to be refused.

## Users reaching each other’s data

My app has user accounts. Make sure each user can only reach their own data: 1) List every API route, server function and database query that reads, changes or deletes a record, including file downloads and admin pages. 2) For each one, check that the server takes the user from their session, never from an id, email or role the browser sends, and only returns or changes records that belong to that user (or their team). 3) Fix any that don’t. 4) Write a test with two accounts: signed in as the first, try to read, change and delete the second one’s records, and expect each to be refused.

## Payments confirmed in the browser

My app takes payments. Check how an order becomes paid, and fix what’s missing: 1) The browser must never mark an order paid: not a success page, not a ?success=true in the address, not a callback in my front end. 2) My server must create each order and set its price, then confirm each payment with the provider before delivering anything: for Stripe, a webhook whose signature I verify, or fetching the Checkout Session or PaymentIntent; for Razorpay, create the order with the Orders API, pass its order_id to Checkout, and verify the payment signature; for PayPal, create and capture the order on my server; for PayTabs, Telr, N-Genius, Tap or Checkout.com, their signature check or a server call to their order-status API. 3) Handling the same event twice must do nothing the second time: store each event or payment id and skip ones I’ve already processed. 4) Show me the code that does each step, or write it if it’s missing.

## Public source maps

My production build publishes source maps, which can show anyone my original source code. Turn off public source maps in my build config (Vite: build.sourcemap = false, or 'hidden' plus deleting the .map files after my error tracker uploads them; Next.js: productionBrowserSourceMaps = false) and redeploy.
