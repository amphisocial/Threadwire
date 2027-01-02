import React from "react";
import { createRoot } from "react-dom/client";
import SalesDemo from "./SalesDemo.jsx";
import callaway from "./customers/callaway.js";

createRoot(document.getElementById("root")).render(<SalesDemo cfg={callaway} />);
