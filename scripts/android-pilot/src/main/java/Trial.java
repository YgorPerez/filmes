package cloud.temestudo.pilot;

final class Trial {
    static int original(String... languages) {
        int selected = -1;
        for (int i = 0; i < languages.length; i++) {
            if ("eng".equals(languages[i]) || "en".equals(languages[i])) {
                if (selected != -1) return -1;
                selected = i;
            }
        }
        return selected;
    }

    long start = -1;
    long waiting;
    private long previousTime;
    private long previousPosition;

    void suspend() { previousTime = -1; }

    // Sampled clock progress is independent of evidence of visible motion.
    void sample(long elapsed, long position) {
        if (position > previousPosition) {
            if (start < 0) start = elapsed;
        } else if (start >= 0 && previousTime >= 0) {
            waiting += elapsed - previousTime;
        }
        previousTime = elapsed;
        previousPosition = position;
    }
}
