"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importStar(require("mongoose"));
const StepSchema = new mongoose_1.Schema({
    id: { type: String },
    step: { type: Number },
    evaluation_previous_goal: { type: String },
    next_goal: { type: String },
    url: { type: String },
}, { _id: false });
const ArtifactSchema = new mongoose_1.Schema({
    testRun: { type: mongoose_1.Schema.Types.ObjectId, ref: "TestRun", required: true },
    type: { type: String, enum: ["recording", "screenshot", "step"], required: true },
    url: { type: String }, // For screenshots and recordings
    steps: { type: [StepSchema] },
    screenshots: { type: [String] },
    recordings: { type: [String] },
    metadata: { type: mongoose_1.Schema.Types.Mixed },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: "User", required: true },
    source: { type: String }, // e.g., 'browseruse'
}, { timestamps: true });
exports.default = mongoose_1.default.model("Artifact", ArtifactSchema);
