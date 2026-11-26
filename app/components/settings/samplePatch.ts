/**
 * A small real diff, drawn by the same renderer with the Code pane's settings. Its lines are short,
 * since the preview may only get half the pane.
 */
export const SAMPLE_PATCH = `diff --git a/src/retry.ts b/src/retry.ts
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,10 +1,12 @@
 import { sleep } from './time'
 async function retry(task, n) {
-  for (let i = 0; i < n; i++) {
+  for (let i = 0; i <= n; i++) {
     const result = await task()
-    if (result != null) {
+    if (result !== null) {
       return result
     }
+    // Back off a bit longer
+    await sleep(100 * 2 ** i)
   }
   return null
 }
`
