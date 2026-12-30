import { NOT_FOUND } from "~/domain/not-found";

// Nuxt's error page takes the whole app down, the live talk it carries with it.
export default defineNuxtPlugin(() => {
  onNuxtReady(() => {
    useRouter().addRoute({ name: NOT_FOUND, path: "/:missing(.*)*", component: () => import("~/components/NotFound.vue") });
  });
});
