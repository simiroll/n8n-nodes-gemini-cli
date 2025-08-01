import type {
	INodeType,
	INodeTypeDescription,
	ISupplyDataFunctions,
	SupplyData,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { spawn } from 'child_process';
// Import necessary LangChain types
import {
	BaseChatModel,
	type BaseChatModelParams,
} from '@langchain/core/language_models/chat_models';
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import type { ChatResult, ChatGenerationChunk } from '@langchain/core/outputs';

import { makeN8nLlmFailedAttemptHandler } from '../n8nLlmFailedAttemptHandler';
import { N8nLlmTracing } from '../N8nLlmTracing';

// Custom Chat Model that wraps gemini-cli
class CustomGeminiCliChatModel extends BaseChatModel {
	private model: string;

	private supplyDataFunctions: ISupplyDataFunctions;

	constructor(
		supplyDataFunctions: ISupplyDataFunctions,
		model: string,
		fields?: Partial<BaseChatModelParams>,
	) {
		super(fields ?? {});
		this.supplyDataFunctions = supplyDataFunctions;
		this.model = model;
	}

	_llmType(): string {
		return 'gemini-cli';
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	bindTools(tools: any[]): this {
		// This is a no-op as gemini-cli does not directly support LangChain's tool binding
		// However, it's required by the BaseChatModel interface for the AI Agent node
		return this;
	}

	async _generate(
		messages: BaseMessage[],
		options: this['ParsedCallOptions'],
		runManager?: CallbackManagerForLLMRun,
	): Promise<ChatResult> {
		// Convert LangChain messages to gemini-cli input
		// This is a simplified conversion. Real implementation might need more complex logic
		const prompt = messages
			.map((msg) => `${msg.name ? `${msg.name}: ` : ''}${msg.content}`)
			.join('\n');

		const args: string[] = [];

		args.push('chat');

		if (this.model) {
			args.push('-m', this.model);
		}

		// Pass the prompt directly without external quotes
		let stdoutData = '';
		let stderrData = '';

		try {
			// Execute gemini-cli with shell: true
			const child = spawn('gemini', args, { shell: true });

			// Write the prompt to stdin
			child.stdin.write(prompt);
			child.stdin.end();

			const stdoutPromise = new Promise<void>((resolve) => {
				child.stdout.on('data', (data) => {
					stdoutData += data.toString();
				});
				child.stdout.on('end', () => {
					resolve();
				});
			});

			const stderrPromise = new Promise<void>((resolve) => {
				child.stderr.on('data', (data) => {
					stderrData += data.toString();
				});
				child.stderr.on('end', () => {
					resolve();
				});
			});

			const exitCodePromise = new Promise<number | null>((resolve, reject) => {
				child.on('close', (code) => {
					resolve(code);
				});
				child.on('error', (err: NodeJS.ErrnoException) => {
					if (err.code === 'ENOENT') {
						reject(
							new NodeOperationError(
								this.supplyDataFunctions.getNode(),
								`'gemini' command not found. Please ensure 'gemini' is installed and available in your system's PATH. Original error: ${err.message}`,
							),
						);
					} else {
						reject(err);
					}
				});
			});

			// Wait for all streams to end and the process to close
			const [exitCode] = await Promise.all([exitCodePromise, stdoutPromise, stderrPromise]);

			if (exitCode !== 0) {
				throw new NodeOperationError(
					this.supplyDataFunctions.getNode(),
					`gemini-cli exited with code ${exitCode}. Stderr: ${stderrData}`,
				);
			}

			// Attempt to parse JSON output from gemini-cli
			let responseContent: string;
			try {
				// Filter out the "Loaded cached credentials." message
				const filteredStdout = stdoutData.replace(/^Loaded cached credentials\.\r?\n?/m, '').trim();
				const jsonOutput = JSON.parse(filteredStdout);
				// Assuming the chat response is in a specific field, e.g., 'text' or 'response'
				responseContent = jsonOutput.text || jsonOutput.response || JSON.stringify(jsonOutput);
			} catch (jsonError) {
				// If not JSON, treat as plain text
				const filteredStdout = stdoutData.replace(/^Loaded cached credentials\.\r?\n?/m, '').trim();
				responseContent = filteredStdout;
			}

			const aiMessage = new AIMessage(responseContent);
			return {
				generations: [{ text: responseContent, message: aiMessage }],
				llmOutput: { stdout: stdoutData, stderr: stderrData },
			};
		} catch (error: any) {
			console.error(`Error executing gemini-cli in CustomGeminiCliChatModel: ${error.message}`);
			throw error;
		}
	}

	// This method is required by BaseChatModel but not directly used in _generate
	_streamResponseChunks(
		messages: BaseMessage[],
		options: this['ParsedCallOptions'],
		runManager?: CallbackManagerForLLMRun,
	): AsyncGenerator<ChatGenerationChunk> {
		// Implement streaming logic if gemini-cli supports streaming output
		// For now, we'll just call _generate and yield the result
		// A more robust implementation would use child.stdout.on('data') to yield chunks
		// eslint-disable-next-line n8n-nodes-base/node-execute-error
		throw new NodeOperationError(
			this.supplyDataFunctions.getNode(),
			'Streaming not yet implemented for CustomGeminiCliChatModel. Implement by yielding ChatGenerationChunk objects.',
		);
	}
}

export class LmChatGoogleGeminiCli implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Google Gemini CLI Chat Model',
		name: 'lmChatGoogleGeminiCli',
		icon: 'file:google.svg',
		group: ['transform'],
		version: 1,
		description: 'Connects to Google Gemini via gemini-cli as a chat model for AI Agent.',
		defaults: {
			name: 'Google Gemini CLI Chat Model',
		},
		inputs: [], // No standard inputs for an LLM node
		outputs: [NodeConnectionTypes.AiLanguageModel], // Outputs an AI Language Model
		outputNames: ['Model'],
		codex: {
			categories: ['AI'],
			subcategories: {
				AI: ['Language Models', 'Root Nodes'],
				'Language Models': ['Chat Models (Recommended)'],
			},
			resources: {
				primaryDocumentation: [
					{
						url: 'https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-gemini-cli/', // Placeholder
					},
				],
			},
		},
		properties: [
			{
				displayName: 'Model',
				name: 'model',
				type: 'options',
				options: [
					{
						name: 'gemini-2.5-pro',
						value: 'gemini-2.5-pro',
					},
					{
						name: 'gemini-2.5-flash',
						value: 'gemini-2.5-flash',
					},
				],
				default: 'gemini-2.5-flash',
				description: 'The model to use for the chat',
			},
		],
	};

	async supplyData(this: ISupplyDataFunctions, itemIndex: number): Promise<SupplyData> {
		const modelName = this.getNodeParameter('model', itemIndex) as string;

		// Instantiate our custom chat model
		const model = new CustomGeminiCliChatModel(this, modelName, {
			callbacks: [new N8nLlmTracing(this)],
			onFailedAttempt: makeN8nLlmFailedAttemptHandler(this),
		});

		return {
			response: model,
		};
	}
}
