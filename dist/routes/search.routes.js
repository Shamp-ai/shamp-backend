"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const search_controller_1 = require("../controllers/search.controller");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
// Name-based search across multiple collections (requires workspace context)
router.get("/names", auth_1.requireWorkspaceAuth, search_controller_1.searchNames);
exports.default = router;
