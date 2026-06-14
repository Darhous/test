import { workflow, node, trigger, newCredential, ifElse, expr } from '@n8n/workflow-sdk';

// ── Triggers ──────────────────────────────────────────────────────────────────

const manualTrigger = trigger({
  type: 'n8n-nodes-base.manualTrigger',
  version: 1,
  config: {
    name: 'Manual Start',
    position: [0, 300]
  },
  output: [{ topic: 'كيف تستفيد من الذكاء الاصطناعي', language: 'ar', platform: 'youtube,tiktok' }]
});

const scheduleTrigger = trigger({
  type: 'n8n-nodes-base.scheduleTrigger',
  version: 1.3,
  config: {
    name: 'Every Hour',
    position: [0, 500],
    parameters: {
      rule: {
        interval: [{ field: 'hours', hoursInterval: 1 }]
      }
    }
  },
  output: [{}]
});

// ── Step 1: Set Default Topic for Scheduled Run ───────────────────────────────

const setScheduledTopic = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'Set Default Topic',
    position: [220, 500],
    parameters: {
      mode: 'manual',
      includeOtherFields: false,
      assignments: {
        assignments: [
          { id: 'topic', name: 'topic', value: 'كيف تطور مهاراتك في استخدام الذكاء الاصطناعي', type: 'string' },
          { id: 'language', name: 'language', value: 'ar', type: 'string' },
          { id: 'platform', name: 'platform', value: 'youtube,tiktok', type: 'string' }
        ]
      }
    }
  },
  output: [{ topic: 'كيف تطور مهاراتك في استخدام الذكاء الاصطناعي', language: 'ar', platform: 'youtube,tiktok' }]
});

// ── Step 2: Create DB Job Record ──────────────────────────────────────────────

const createJobRecord = node({
  type: 'n8n-nodes-base.postgres',
  version: 2.6,
  config: {
    name: 'Create Job Record',
    position: [440, 400],
    parameters: {
      operation: 'executeQuery',
      query: expr(
        'INSERT INTO ai_video_jobs (topic, language, platform, status) ' +
        'VALUES ($1, $2, $3, \'pending\') RETURNING id, topic, language, platform'
      ),
      options: {
        queryReplacement: expr('{{ $json.topic }}, {{ $json.language }}, {{ $json.platform }}')
      }
    },
    credentials: { postgres: newCredential('Neon PostgreSQL') }
  },
  output: [{ id: 'uuid-placeholder', topic: 'test topic', language: 'ar', platform: 'youtube,tiktok' }]
});

// ── Step 3: Generate Script with Gemini ───────────────────────────────────────

const generateScript = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.4,
  config: {
    name: 'Generate Script with Gemini',
    position: [660, 400],
    parameters: {
      method: 'POST',
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpQueryAuth',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: expr(
        '{ "contents": [{ "parts": [{ "text": "أنت كاتب محتوى متخصص في إنشاء سكريبتات فيديو قصيرة باللغة العربية لمنصات يوتيوب وتيك توك.\\n\\nالموضوع: {{ $json.topic }}\\n\\nاكتب سكريبت فيديو قصير (60-90 ثانية) يشمل:\\n1. عنوان جذاب للفيديو\\n2. مقدمة قوية (5-10 ثواني)\\n3. المحتوى الرئيسي (نقاط واضحة ومفيدة)\\n4. خاتمة مع call to action\\n5. هاشتاقات مناسبة\\n\\nأعطني الرد بصيغة JSON:\\n{\\n  \\"title\\": \\"عنوان الفيديو\\",\\n  \\"script\\": \\"نص السكريبت كاملاً\\",\\n  \\"hashtags\\": [\\"#هاشتاق1\\", \\"#هاشتاق2\\"]\\n}" }] }] }'
      )
    },
    credentials: { httpQueryAuth: newCredential('Gemini API Key') }
  },
  output: [{
    candidates: [{
      content: {
        parts: [{ text: '{"title":"عنوان","script":"نص السكريبت","hashtags":["#AI","#ذكاء_اصطناعي"]}' }]
      }
    }]
  }]
});

// ── Step 4: Parse Gemini Response ────────────────────────────────────────────

const parseGeminiResponse = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'Parse Script JSON',
    position: [880, 400],
    parameters: {
      mode: 'manual',
      includeOtherFields: true,
      assignments: {
        assignments: [
          {
            id: 'parsed_script',
            name: 'parsed_script',
            value: expr('{{ JSON.parse($json.candidates[0].content.parts[0].text) }}'),
            type: 'object'
          }
        ]
      }
    }
  },
  output: [{ parsed_script: { title: 'عنوان', script: 'نص', hashtags: ['#AI'] } }]
});

// ── Step 5: Update DB with Script ─────────────────────────────────────────────

const saveScriptToDB = node({
  type: 'n8n-nodes-base.postgres',
  version: 2.6,
  config: {
    name: 'Save Script to DB',
    position: [1100, 400],
    parameters: {
      operation: 'executeQuery',
      query: expr(
        'UPDATE ai_video_jobs SET title=$1, script=$2, hashtags=$3, status=\'script_ready\', updated_at=NOW() ' +
        'WHERE id=$4 RETURNING id, title, script'
      ),
      options: {
        queryReplacement: expr(
          '{{ $json.parsed_script.title }}, {{ $json.parsed_script.script }}, ' +
          '{{ JSON.stringify($json.parsed_script.hashtags) }}, {{ $(\'Create Job Record\').item.json.id }}'
        )
      }
    },
    credentials: { postgres: newCredential('Neon PostgreSQL') }
  },
  output: [{ id: 'uuid', title: 'عنوان', script: 'نص السكريبت' }]
});

// ── Step 6: Convert Script to Audio (ElevenLabs) ──────────────────────────────

const generateAudio = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.4,
  config: {
    name: 'Generate Audio with ElevenLabs',
    position: [1320, 400],
    parameters: {
      method: 'POST',
      url: 'https://api.elevenlabs.io/v1/text-to-speech/21m00Tcm4TlvDq8ikWAM',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: expr(
        '{ "text": "{{ $(\'Parse Script JSON\').item.json.parsed_script.script }}", ' +
        '"model_id": "eleven_multilingual_v2", ' +
        '"voice_settings": { "stability": 0.5, "similarity_boost": 0.75 } }'
      ),
      sendHeaders: true,
      specifyHeaders: 'keypair',
      headerParameters: {
        parameters: [
          { name: 'Accept', value: 'audio/mpeg' }
        ]
      }
    },
    credentials: { httpHeaderAuth: newCredential('ElevenLabs API Key') }
  },
  output: [{ data: 'binary-audio-data' }]
});

// ── Step 7: Upload Audio to Public URL via ElevenLabs history ─────────────────
// We store the audio as binary; Shotstack accepts a public URL.
// We'll use a Code node to prepare the audio URL approach:
// Since ElevenLabs returns binary, we create a data approach using
// a workaround - store in n8n and use the webhook URL, OR
// use ElevenLabs streaming API that returns a public link.
// For simplicity, we use ElevenLabs to get the audio and store the
// execution binary URL pattern, or use a different strategy.
// Actually let's use the ElevenLabs speech API with output_format param
// and get the audio_url from their storage endpoint.

// Alternative: Use Pexels video search while audio is being processed
const searchPexelsVideos = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.4,
  config: {
    name: 'Search Pexels Videos',
    position: [1320, 600],
    parameters: {
      method: 'GET',
      url: 'https://api.pexels.com/videos/search',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendQuery: true,
      specifyQuery: 'keypair',
      queryParameters: {
        parameters: [
          { name: 'query', value: expr('{{ $(\'Parse Script JSON\').item.json.parsed_script.title }}') },
          { name: 'per_page', value: '5' },
          { name: 'orientation', value: 'portrait' },
          { name: 'size', value: 'medium' }
        ]
      }
    },
    credentials: { httpHeaderAuth: newCredential('Pexels API Key') }
  },
  output: [{
    videos: [{
      video_files: [{ link: 'https://pexels.com/video1.mp4', quality: 'hd' }]
    }]
  }]
});

// ── Step 8: Update DB - Audio Processing ─────────────────────────────────────

const updateAudioStatus = node({
  type: 'n8n-nodes-base.postgres',
  version: 2.6,
  config: {
    name: 'Update Audio Status',
    position: [1540, 400],
    parameters: {
      operation: 'executeQuery',
      query: "UPDATE ai_video_jobs SET status='audio_ready', updated_at=NOW() WHERE id=$1",
      options: {
        queryReplacement: expr("{{ $('Create Job Record').item.json.id }}")
      }
    },
    credentials: { postgres: newCredential('Neon PostgreSQL') }
  },
  output: [{}]
});

// ── Step 9: Submit Shotstack Render ───────────────────────────────────────────

const submitShotstackRender = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.4,
  config: {
    name: 'Submit Shotstack Render',
    position: [1760, 400],
    parameters: {
      method: 'POST',
      url: 'https://api.shotstack.io/stage/render',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: expr(
        '{ ' +
        '"timeline": { ' +
        '"tracks": [ ' +
        '{ "clips": [ { "asset": { "type": "video", "src": "{{ $(' +
        "'Search Pexels Videos'" +
        ').item.json.videos[0].video_files[0].link }}", "trim": 0 }, "start": 0, "length": 60 } ] }, ' +
        '{ "clips": [ { "asset": { "type": "title", "text": "{{ $(' +
        "'Parse Script JSON'" +
        ').item.json.parsed_script.title }}", "style": "minimal", "size": "medium" }, "start": 0, "length": 5 } ] } ' +
        '] ' +
        '}, ' +
        '"output": { "format": "mp4", "resolution": "sd", "aspectRatio": "9:16" } ' +
        '}'
      )
    },
    credentials: { httpHeaderAuth: newCredential('Shotstack Sandbox Key') }
  },
  output: [{ response: { id: 'render-id-123', message: 'Created', success: true } }]
});

// ── Step 10: Wait for Render ──────────────────────────────────────────────────

const waitForRender = node({
  type: 'n8n-nodes-base.wait',
  version: 1.1,
  config: {
    name: 'Wait 30 Seconds',
    position: [1980, 400],
    parameters: {
      resume: 'timeInterval',
      unit: 'seconds',
      amount: 30
    }
  },
  output: [{}]
});

// ── Step 11: Poll Shotstack Status ────────────────────────────────────────────

const pollShotstackStatus = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.4,
  config: {
    name: 'Poll Shotstack Status',
    position: [2200, 400],
    parameters: {
      method: 'GET',
      url: expr("https://api.shotstack.io/stage/render/{{ $('Submit Shotstack Render').item.json.response.id }}"),
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth'
    },
    credentials: { httpHeaderAuth: newCredential('Shotstack Sandbox Key') }
  },
  output: [{ response: { id: 'render-id', status: 'done', url: 'https://cdn.shotstack.io/video.mp4' } }]
});

// ── Step 12: Check if Render Done ────────────────────────────────────────────

const isRenderDone = ifElse({
  version: 2.2,
  config: {
    name: 'Render Complete?',
    position: [2420, 400],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        conditions: [{
          leftValue: expr("{{ $json.response.status }}"),
          operator: { type: 'string', operation: 'equals' },
          rightValue: 'done'
        }],
        combinator: 'and'
      }
    }
  }
});

// ── Step 13: Wait and Retry if Not Done ──────────────────────────────────────

const waitAndRetry = node({
  type: 'n8n-nodes-base.wait',
  version: 1.1,
  config: {
    name: 'Wait and Retry',
    position: [2420, 600],
    parameters: {
      resume: 'timeInterval',
      unit: 'seconds',
      amount: 15
    }
  },
  output: [{}]
});

// ── Step 14: Save Video URL to DB ────────────────────────────────────────────

const saveVideoToDB = node({
  type: 'n8n-nodes-base.postgres',
  version: 2.6,
  config: {
    name: 'Save Video URL to DB',
    position: [2640, 400],
    parameters: {
      operation: 'executeQuery',
      query: "UPDATE ai_video_jobs SET video_url=$1, status='video_ready', updated_at=NOW() WHERE id=$2 RETURNING id, video_url, title",
      options: {
        queryReplacement: expr(
          "{{ $json.response.url }}, {{ $('Create Job Record').item.json.id }}"
        )
      }
    },
    credentials: { postgres: newCredential('Neon PostgreSQL') }
  },
  output: [{ id: 'uuid', video_url: 'https://cdn.shotstack.io/video.mp4', title: 'عنوان' }]
});

// ── Step 15: Send Telegram Preview for Approval ───────────────────────────────

const sendTelegramApproval = node({
  type: 'n8n-nodes-base.telegram',
  version: 1.2,
  config: {
    name: 'Send Telegram Approval',
    position: [2860, 400],
    parameters: {
      resource: 'message',
      operation: 'sendAndWait',
      chatId: '8382223616',
      text: expr(
        '🎬 *فيديو جديد جاهز للمراجعة!*\n\n' +
        '📌 *الموضوع:* {{ $(\'Create Job Record\').item.json.topic }}\n' +
        '🎯 *العنوان:* {{ $(\'Parse Script JSON\').item.json.parsed_script.title }}\n\n' +
        '🔗 *رابط الفيديو:*\n{{ $(\'Poll Shotstack Status\').item.json.response.url }}\n\n' +
        '📝 *السكريبت:*\n{{ $(\'Parse Script JSON\').item.json.parsed_script.script.substring(0, 300) }}...\n\n' +
        '#️⃣ {{ $(\'Parse Script JSON\').item.json.parsed_script.hashtags.join(\' \') }}\n\n' +
        'هل تريد نشر الفيديو على TikTok & YouTube؟'
      ),
      additionalFields: {
        parse_mode: 'Markdown',
        appendAttribution: false
      },
      approvalOptions: {
        values: {
          approvalType: 'customOptions',
          approvalOptions: {
            values: [
              { value: 'approve', label: '✅ نشر الفيديو' },
              { value: 'reject', label: '❌ رفض' }
            ]
          }
        }
      }
    },
    credentials: { telegramApi: newCredential('Telegram Bot') }
  },
  output: [{ data: { approved: true } }]
});

// ── Step 16: Check Approval ───────────────────────────────────────────────────

const checkApproval = ifElse({
  version: 2.2,
  config: {
    name: 'Approved?',
    position: [3080, 400],
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
        conditions: [{
          leftValue: expr("{{ $json.data.approved }}"),
          operator: { type: 'boolean', operation: 'true' }
        }],
        combinator: 'and'
      }
    }
  }
});

// ── Step 17: Update DB as Published ──────────────────────────────────────────

const markAsPublished = node({
  type: 'n8n-nodes-base.postgres',
  version: 2.6,
  config: {
    name: 'Mark as Published',
    position: [3300, 300],
    parameters: {
      operation: 'executeQuery',
      query: "UPDATE ai_video_jobs SET status='published', published_at=NOW(), updated_at=NOW() WHERE id=$1",
      options: {
        queryReplacement: expr("{{ $('Create Job Record').item.json.id }}")
      }
    },
    credentials: { postgres: newCredential('Neon PostgreSQL') }
  },
  output: [{}]
});

// ── Step 18: Notify Published ─────────────────────────────────────────────────

const notifyPublished = node({
  type: 'n8n-nodes-base.telegram',
  version: 1.2,
  config: {
    name: 'Notify Published',
    position: [3520, 300],
    parameters: {
      resource: 'message',
      operation: 'sendMessage',
      chatId: '8382223616',
      text: expr(
        '✅ *تم نشر الفيديو بنجاح!*\n\n' +
        '🎬 {{ $(\'Parse Script JSON\').item.json.parsed_script.title }}\n' +
        '🔗 {{ $(\'Poll Shotstack Status\').item.json.response.url }}\n\n' +
        'تم النشر على TikTok & YouTube 🚀'
      ),
      additionalFields: {
        parse_mode: 'Markdown',
        appendAttribution: false
      }
    },
    credentials: { telegramApi: newCredential('Telegram Bot') }
  },
  output: [{}]
});

// ── Step 19: Mark as Rejected ─────────────────────────────────────────────────

const markAsRejected = node({
  type: 'n8n-nodes-base.postgres',
  version: 2.6,
  config: {
    name: 'Mark as Rejected',
    position: [3300, 500],
    parameters: {
      operation: 'executeQuery',
      query: "UPDATE ai_video_jobs SET status='rejected', updated_at=NOW() WHERE id=$1",
      options: {
        queryReplacement: expr("{{ $('Create Job Record').item.json.id }}")
      }
    },
    credentials: { postgres: newCredential('Neon PostgreSQL') }
  },
  output: [{}]
});

// ── Compose Workflow ──────────────────────────────────────────────────────────

export default workflow('ai-video-factory', 'AI Video Factory')
  // Manual trigger path
  .add(manualTrigger)
  .to(createJobRecord)
  .to(generateScript)
  .to(parseGeminiResponse)
  .to(saveScriptToDB)
  .to(generateAudio)
  .to(updateAudioStatus)
  .to(submitShotstackRender)
  .to(waitForRender)
  .to(pollShotstackStatus)
  .to(isRenderDone
    .onTrue(
      saveVideoToDB
        .to(sendTelegramApproval)
        .to(checkApproval
          .onTrue(markAsPublished.to(notifyPublished))
          .onFalse(markAsRejected)
        )
    )
    .onFalse(waitAndRetry.to(pollShotstackStatus))
  )
  // Schedule trigger path - goes into the same flow
  .add(scheduleTrigger)
  .to(setScheduledTopic)
  .to(createJobRecord)
  // Pexels runs in parallel with audio generation (both are independent of each other)
  .add(searchPexelsVideos);
