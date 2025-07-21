"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const tts_controller_1 = require("../controllers/tts.controller");
const auth_1 = require("../middleware/auth");
const ttsRateLimiter_1 = require("../middleware/ttsRateLimiter");
const validate_1 = require("../middleware/validate");
const zod_1 = require("zod");
const objectIdRegex = /^[a-f\d]{24}$/i;
const idParamSchema = zod_1.z.object({ id: zod_1.z.string().regex(objectIdRegex, 'Invalid id') });
const router = (0, express_1.Router)();
// POST /api/tts/testrun/:id – generate & stream narration audio for a test run
router.post('/testrun/:id', auth_1.requireWorkspaceAuth, (0, validate_1.validateParams)(idParamSchema), ttsRateLimiter_1.ttsRateLimiter, tts_controller_1.generateRunNarration);
exports.default = router;
