// Offline lab only. Receive mono s16le, return aggregates, never emit text.
#include <whisper.h>
#include <algorithm>
#include <cstdio>
#include <memory>
#include <vector>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

int main(int argc, char **argv) {
    if (argc != 3) return 2;
#ifdef _WIN32
    if (_setmode(_fileno(stdin), _O_BINARY) == -1) return 2;
#endif
    constexpr int limit = 30 * WHISPER_SAMPLE_RATE;
    std::vector<int16_t> raw(limit + 1);
    const auto bytes = fread(raw.data(), 1, limit * 2 + 1, stdin);
    if (ferror(stdin) || !bytes || bytes % 2) return 2;
    const int size = bytes / 2;
    std::vector<float> audio(size);
    for (int i = 0; i < size; ++i) audio[i] = raw[i] / 32768.0f;

    whisper_log_set([](ggml_log_level, const char *, void *) {}, nullptr);
    auto options = whisper_context_default_params();
    options.use_gpu = false;
    std::unique_ptr<whisper_context, decltype(&whisper_free)> context(
        whisper_init_from_file_with_params(argv[1], options), whisper_free);
    auto *ctx = context.get();
    if (!ctx || !whisper_is_multilingual(ctx)) return 3;

    auto params = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    params.n_threads = 3;
    params.language = "auto";
    params.no_context = true;
    params.print_progress = params.print_realtime = params.print_timestamps = false;
    params.vad = true;
    params.vad_model_path = argv[2];
    if (whisper_full(ctx, params, audio.data(), size) != 0) return 4;

    int count = 0, duration = 0, previous = 0;
    for (int i = 0; i < whisper_full_n_segments(ctx); ++i) {
        const int tokens = whisper_full_n_tokens(ctx, i);
        double sum = 0;
        for (int j = 0; j < tokens; ++j)
            sum += whisper_full_get_token_data(ctx, i, j).plog;
        if (!(tokens && sum / tokens > -1 &&
              whisper_full_get_segment_no_speech_prob(ctx, i) < 0.4f)) continue;

        // Timestamps are in centiseconds and may extend into padding.
        const int start = std::max<int64_t>(previous, 10 * whisper_full_get_segment_t0(ctx, i));
        const int end = std::min<int64_t>(size / 16, 10 * whisper_full_get_segment_t1(ctx, i));
        if (end <= start) continue;
        ++count;
        duration += end - start;
        previous = end;
    }
    if (!count) {
        puts("und 0 0 0");
        return 0;
    }

    // Reuse the VAD-filtered mel input to obtain the full language distribution.
    std::vector<float> probabilities(whisper_lang_max_id() + 1);
    const int id = whisper_lang_auto_detect(ctx, 0, params.n_threads, probabilities.data());
    if (id < 0 || id != whisper_full_lang_id(ctx)) return 5;
    printf("%s %.9g %d %d\n", whisper_lang_str(id), probabilities[id], count, duration);
}
