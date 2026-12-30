package cloud.temestudo.pilot;

public class TrialTest {
    public static void main(String[] args) {
        assert Trial.original("por", "eng") == 1;
        assert Trial.original("en") == 0;
        assert Trial.original("por", null, "und") == -1;
        assert Trial.original("en", "eng") == -1;
        Trial trial = new Trial();
        trial.sample(0, 0);
        trial.sample(500, 100);
        trial.sample(1000, 100);
        trial.sample(1500, 600);
        assert trial.start == 500;
        assert trial.waiting == 500;
        trial.suspend();
        trial.sample(12000, 600);
        assert trial.waiting == 500;
    }
}
