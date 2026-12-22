import express from "express";

const app = express();
const port = Number(process.env.PORT) || 3000;

app.get("/", (_req, res) => {
	res.json({ message: "CollabCode API" });
});

app.get("/health", (_req, res) => {
	res.json({ status: "ok" });
});

app.listen(port, () => {
	console.log(`CollabCode API listening on http://localhost:${port}`);
});
