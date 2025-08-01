const { LmChatGoogleGeminiCliNode } = require('./dist/nodes-langchain/nodes/llms/LmChatGoogleGeminiCli/LmChatGoogleGeminiCli.node');

module.exports = {
    "nodes": [
        LmChatGoogleGeminiCliNode
    ],
    version: require('./package.json').version,
};
