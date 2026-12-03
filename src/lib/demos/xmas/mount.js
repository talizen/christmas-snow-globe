import { createDemoEnv } from "../../demoEnv.js";
import { startXmas } from "./main.js";

// 合集站的案例运行器（components/DemoPlayer.tsx）调 mount(容器)，换页时调返回的函数收掉一切
export function mount(root) {
  root.className = "demo-stage demo-xmas";
  const env = createDemoEnv(root);
  startXmas(root, env);
  return () => env.dispose();
}
