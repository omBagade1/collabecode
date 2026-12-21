import express from "express";

const app = express();
const port = Number(process.env.PORT) || 3000;

app.use(express.json());

app.get("/", (_req, res) => {
	res.json({ message: "Welcome to the demo Express server" });
});

app.get("/health", (_req, res) => {
	res.json({ status: "ok" });
});

app.post("/echo", (req, res) => {
	res.json({ received: req.body });
});

app.listen(port, () => {
	console.log(`Demo server listening on http://localhost:${port}`);
});
