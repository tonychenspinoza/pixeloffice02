/**
 * 模型列表：显示为 模型名 + 消耗倍数 Nx（参考 EasyClaw / 主流定价）
 * multiplier: 相对基准的消耗倍数，如 0.5x、1x、1.75x、3x
 */
(function (global) {
    var MODEL_LIST = [
        { id: 'chatgpt-test', nameKey: 'model_chatgpt_test', multiplier: 0, priceDisplay: '测试', testUse: true },
        { id: 'gemini-2.0-flash', nameKey: 'model_gemini_20_flash', multiplier: 0.5, priceDisplay: '¥0.004/次' },
        { id: 'gemini-2.5-flash', nameKey: 'model_gemini_25_flash', multiplier: 0.6, priceDisplay: '¥0.006/次' },
        { id: 'gpt-4o-mini', nameKey: 'model_gpt4o_mini', multiplier: 0.6, priceDisplay: '¥0.008/次' },
        { id: 'gpt-4o', nameKey: 'model_gpt4o', multiplier: 1.75, priceDisplay: '¥0.025/次' },
        { id: 'claude-3-5-haiku', nameKey: 'model_claude_35_haiku', multiplier: 1, priceDisplay: '¥0.008/次' },
        { id: 'claude-3-5-sonnet', nameKey: 'model_claude_35_sonnet', multiplier: 3, priceDisplay: '¥0.045/次' },
        { id: 'moonshot-kimi-k2', nameKey: 'model_kimi_k2', multiplier: 0.6, priceDisplay: '¥0.006/次' }
    ];

    function getActivatedModels() {
        try {
            var raw = localStorage.getItem('pixel_activated_models');
            return raw ? JSON.parse(raw) : [];
        } catch (e) {
            return [];
        }
    }

    function setActivatedModels(arr) {
        localStorage.setItem('pixel_activated_models', JSON.stringify(arr));
    }

    function activateModel(modelId) {
        var list = getActivatedModels();
        if (list.indexOf(modelId) === -1) list.push(modelId);
        setActivatedModels(list);
    }

    function isModelActivated(modelId) {
        return getActivatedModels().indexOf(modelId) !== -1;
    }

    function formatMultiplier(m) {
        if (m == null) return '1x';
        var n = Number(m);
        return (n % 1 === 0 ? n : n.toFixed(2).replace(/\.?0+$/, '')) + 'x';
    }

    global.PixelModels = {
        list: MODEL_LIST,
        getActivated: getActivatedModels,
        setActivated: setActivatedModels,
        activate: activateModel,
        isActivated: isModelActivated,
        formatMultiplier: formatMultiplier
    };
})(typeof window !== 'undefined' ? window : this);
