// vue-router decides once, as it is first imported, whether there is a browser's document. A file that registers one
// and then imports a component reaching the router would leave that answer standing for every later file, where the
// document is gone again; loaded here first, the answer is the same whatever order the files run in.
import "vue-router";
