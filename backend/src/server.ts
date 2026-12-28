import app from "./app";
import { waitForDatabase } from "./lib/database-ready";

const PORT = process.env.PORT || 3000;

async function startServer() {
  await waitForDatabase();
  app.listen(PORT, () => {
    console.log(`🚀 Solara Core Backend running on port ${PORT}`);
  });
}

startServer();
