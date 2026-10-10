# Scripts

## `workspace-inventory.ts`: pick DEFAULT_PROJECT_ID and GA4_PROPERTY_ID

The app has one shared workspace: the existing Firestore project that holds
Ducere's data (`DEFAULT_PROJECT_ID`), and one GA4 property (`GA4_PROPERTY_ID`).
This script lists what's in Firestore so you can pick both. **It only reads**:
it never writes, moves or deletes anything.

1. In the repo root, make sure `.env.local` has the production Firebase
   settings the app uses: `FIREBASE_PROJECT_ID`, and either
   `FIREBASE_SERVICE_ACCOUNT_KEY` (the base64 service-account key, as on
   Vercel) or `GOOGLE_APPLICATION_CREDENTIALS` (a path to the downloaded
   key file, never committed).
2. Run `npm install` once, then:

   ```sh
   npm run inventory:workspace            # readable report
   npm run inventory:workspace -- --json  # the same, as JSON
   ```

   Node 22.6 or later is needed (see `.nvmrc`).
3. It prints every `projects/{id}` (name, owner's email, when it was created
   and last changed, its months with the first/last month and how many are
   closed, and how many costs, returns, source mappings, AI overviews,
   overview notes, LinkedIn imports and email imports it has), most data
   first, then every stored GA4 connection (`integrations/{uid}`: the user's
   email and the property id they connected).
4. Pick the project holding the real data (usually the first one listed:
   most months and records, latest month) as `DEFAULT_PROJECT_ID`, and the
   property id its owner connected as `GA4_PROPERTY_ID`. The script prints a
   suggestion; check it rather than copying it blindly.

Without the script:

- **DEFAULT_PROJECT_ID**: Firebase console > Firestore Database > Data >
  `projects`. Each document id is a project id; open one to see its `name` and
  `ownerId`, and its `periods` subcollection for the months entered.
- **GA4_PROPERTY_ID**: Google Analytics > Admin > Property settings >
  "Property ID" (a number such as `123456789`, not the `G-…` measurement id).
  The app's service account must have Viewer access on that property (Admin >
  Property access management). The id users connected before is also in
  Firestore at `integrations/{uid}` > `googleAnalytics.propertyId`.

Other projects in `projects/` are left exactly as they are; the app just no
longer opens them.
