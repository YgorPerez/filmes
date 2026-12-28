package main

import (
	"bytes"
	"context"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"sync"
	"testing"
	"time"
)

const fakeCode = "abcdefghijklmnopqrstuv"

// fakeTV is Google TV's remote service on this machine. It speaks in the
// bytes of the protocol's own definitions, written by hand, so that our
// reading and writing of them is checked against something else.
type fakeTV struct {
	t            *testing.T
	own          tls.Certificate
	keys, setups net.Listener
	// off: its screen is off when a phone connects.
	off bool

	mu     sync.Mutex
	known  map[string]bool
	code   chan string
	opened chan string
}

func hexed(s string) string { return hex.EncodeToString([]byte(s)) }

func unhex(s string) []byte {
	b, err := hex.DecodeString(strings.ReplaceAll(s, " ", ""))
	if err != nil {
		panic(err)
	}
	return b
}

func newFakeTV(t *testing.T) *fakeTV {
	t.Helper()
	identity, err := newTVIdentity()
	if err != nil {
		t.Fatal(err)
	}
	own, err := identity.certificate()
	if err != nil {
		t.Fatal(err)
	}
	tv := &fakeTV{t: t, own: own, known: map[string]bool{}, code: make(chan string, 1), opened: make(chan string, 8)}
	tv.setups = tv.listen(func(*x509.Certificate) bool { return true }, tv.pair)
	tv.keys = tv.listen(func(c *x509.Certificate) bool {
		tv.mu.Lock()
		defer tv.mu.Unlock()
		return tv.known[string(c.Raw)]
	}, tv.remote)
	return tv
}

func (tv *fakeTV) ports() tvPorts {
	return tvPorts{
		Keys:  tv.keys.Addr().(*net.TCPAddr).Port,
		Setup: tv.setups.Addr().(*net.TCPAddr).Port,
	}
}

func (tv *fakeTV) listen(known func(*x509.Certificate) bool, serve func(*tls.Conn) error) net.Listener {
	l, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{
		Certificates: []tls.Certificate{tv.own},
		ClientAuth:   tls.RequireAnyClientCert,
		VerifyPeerCertificate: func(raw [][]byte, _ [][]*x509.Certificate) error {
			c, err := x509.ParseCertificate(raw[0])
			if err == nil && !known(c) {
				err = errors.New("not set up")
			}
			return err
		},
	})
	if err != nil {
		tv.t.Fatal(err)
	}
	tv.t.Cleanup(func() { l.Close() })
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			go func() {
				defer c.Close()
				if c.(*tls.Conn).Handshake() == nil {
					_ = serve(c.(*tls.Conn))
				}
			}()
		}
	}()
	return l
}

func readHex(c io.Reader) (string, error) {
	size := make([]byte, 1)
	if _, err := io.ReadFull(c, size); err != nil {
		return "", err
	}
	b := make([]byte, size[0])
	_, err := io.ReadFull(c, b)
	return hex.EncodeToString(b), err
}

func sendHex(c io.Writer, s string) {
	b := unhex(s)
	_, _ = c.Write(append([]byte{byte(len(b))}, b...))
}

func (tv *fakeTV) digest(phone *x509.Certificate, nonce string) string {
	own, _ := x509.ParseCertificate(tv.own.Certificate[0])
	h := sha256.New()
	for _, c := range []*x509.Certificate{phone, own} {
		key := c.PublicKey.(*rsa.PublicKey)
		h.Write(unhex(key.N.Text(16)))
		h.Write(unhex(fmt.Sprintf("%06x", key.E)))
	}
	h.Write(unhex(nonce))
	return hex.EncodeToString(h.Sum(nil))
}

func (tv *fakeTV) pair(c *tls.Conn) error {
	phone := c.ConnectionState().PeerCertificates[0]
	want := []string{
		"080210c801 5213 0a09" + hexed("atvremote") + "1206" + hexed("Finder"),
		"080210c801 a20108 0a0408031006 1801",
		"080210c801 f20108 0a0408031006 1001",
	}
	answers := []string{"080210c801 5a00", "080210c801 a20108 120408031006 1802", "080210c801 fa0100"}
	for i, answer := range answers {
		said, err := readHex(c)
		if err != nil {
			return err
		}
		if want := strings.ReplaceAll(want[i], " ", ""); said != want {
			tv.t.Errorf("setup step %d: %s, want %s", i, said, want)
		}
		sendHex(c, answer)
	}
	secret := tv.digest(phone, "beef")
	tv.code <- secret[:2] + "beef"
	said, err := readHex(c)
	if err != nil {
		return err
	}
	if said != "080210c801c202220a20"+secret {
		sendHex(c, "0802 109203")
		return nil
	}
	tv.mu.Lock()
	tv.known[string(phone.Raw)] = true
	tv.mu.Unlock()
	sendHex(c, "080210c801 ca0222 0a20"+secret)
	return nil
}

func (tv *fakeTV) remote(c *tls.Conn) error {
	// It offers what it can: keys, links and the rest.
	sendHex(c, "0a03 08ee04")
	said, err := readHex(c)
	if err != nil {
		return err
	}
	phone := "1217 1801 220131 2a09" + hexed("atvremote") + "3205" + hexed("1.0.0")
	// Of what it offered, keys, power and links: 2, 32 and 512.
	if want := strings.ReplaceAll("0a1c 08a204"+phone, " ", ""); said != want {
		tv.t.Errorf("configure: %s, want %s", said, want)
	}
	sendHex(c, "1203 08ee04")
	if _, err := readHex(c); err != nil {
		return err
	}
	sendHex(c, "4202 0807")
	if said, _ := readHex(c); said != "4a020807" {
		tv.t.Errorf("pong: %s", said)
	}
	if tv.off {
		sendHex(c, "c20202 0800")
	} else {
		sendHex(c, "c20202 0801")
	}
	for {
		said, err := readHex(c)
		if err != nil {
			return err
		}
		tv.opened <- said
	}
}

func pairedWith(t *testing.T, tv *fakeTV) (tvIdentity, string) {
	t.Helper()
	identity, err := newTVIdentity()
	if err != nil {
		t.Fatal(err)
	}
	p, err := startPairing(t.Context(), identity, tv.setups.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if err := p.Finish(<-tv.code); err != nil {
		t.Fatal(err)
	}
	return identity, p.Pin
}

func opening(link string) string {
	b := []byte(link)
	inner := append([]byte{0x0a, byte(len(b))}, b...)
	return hex.EncodeToString(append([]byte{0xd2, 0x05, byte(len(inner))}, inner...))
}

func TestASetUpTVOpensTheLink(t *testing.T) {
	tv := newFakeTV(t)
	identity, pin := pairedWith(t, tv)
	link := finderLink(finderApp, fakeCode)
	if link != "https://finder.temestudo.cloud/abrir-na-tv#"+fakeCode {
		t.Fatal(link)
	}
	if err := openLink(t.Context(), identity, pin, tv.keys.Addr().String(), link); err != nil {
		t.Fatal(err)
	}
	if got := <-tv.opened; got != opening(link) {
		t.Fatalf("got %s", got)
	}
}

func TestATVThatIsOffIsWokenFirst(t *testing.T) {
	tv := newFakeTV(t)
	tv.off = true
	identity, pin := pairedWith(t, tv)
	link := finderLink(finderApp, fakeCode)
	if err := openLink(t.Context(), identity, pin, tv.keys.Addr().String(), link); err != nil {
		t.Fatal(err)
	}
	// WAKEUP, 224, one short press.
	if got := <-tv.opened; got != "520508e0011003" {
		t.Fatalf("got %s", got)
	}
	if got := <-tv.opened; got != opening(link) {
		t.Fatalf("got %s", got)
	}
}

func TestAnotherCertificateGetsNothing(t *testing.T) {
	tv, other := newFakeTV(t), newFakeTV(t)
	identity, pin := pairedWith(t, tv)
	other.known = tv.known
	err := openLink(t.Context(), identity, pin, other.keys.Addr().String(), finderLink(finderApp, fakeCode))
	if !errors.Is(err, errOtherTV) {
		t.Fatalf("got %v", err)
	}
	select {
	case got := <-other.opened:
		t.Fatalf("it got %s", got)
	case <-time.After(50 * time.Millisecond):
	}
}

func TestATVThatForgotThisComputerRefuses(t *testing.T) {
	tv := newFakeTV(t)
	identity, pin := pairedWith(t, tv)
	tv.mu.Lock()
	clear(tv.known)
	tv.mu.Unlock()
	err := openLink(t.Context(), identity, pin, tv.keys.Addr().String(), finderLink(finderApp, fakeCode))
	if !errors.Is(err, errRefused) {
		t.Fatalf("got %v", err)
	}
}

func TestAWrongCodeLeavesTheTVsCodeOnTheScreen(t *testing.T) {
	tv := newFakeTV(t)
	identity, _ := newTVIdentity()
	p, err := startPairing(t.Context(), identity, tv.setups.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	code := <-tv.code
	wrong := "00"
	if strings.HasPrefix(code, wrong) {
		wrong = "01"
	}
	if err := p.Finish(wrong + code[2:]); !errors.Is(err, errWrongCode) {
		t.Fatalf("got %v", err)
	}
	if err := p.Finish(strings.ToUpper(code)); err != nil {
		t.Fatal(err)
	}
}

// Reading the code on the TV takes longer than any answer of the TV.
func TestTheCodeMayTakeItsTime(t *testing.T) {
	before := tvAnswerTime
	tvAnswerTime = 300 * time.Millisecond
	t.Cleanup(func() { tvAnswerTime = before })
	tv := newFakeTV(t)
	identity, _ := newTVIdentity()
	p, err := startPairing(t.Context(), identity, tv.setups.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	code := <-tv.code
	time.Sleep(2 * tvAnswerTime)
	if err := p.Finish(code); err != nil {
		t.Fatal(err)
	}
}

func TestASilentAddressIsAway(t *testing.T) {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := l.Addr().String()
	l.Close()
	identity, _ := newTVIdentity()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	err = openLink(ctx, identity, "x", address, "")
	if err == nil || errors.Is(err, errRefused) || errors.Is(err, errOtherTV) {
		t.Fatalf("got %v", err)
	}
}

// A modulus or a message can have any bytes; a broken one must not panic.
func TestABrokenMessageIsAnError(t *testing.T) {
	for _, s := range []string{"0a", "0a05aa", "07", "80808080808080808080808001", "0affffffff7f"} {
		if _, err := readFields(unhex(s)); err == nil {
			t.Errorf("%s was read", s)
		}
	}
	if _, err := readFrame(bytes.NewReader(unhex("ffffffff7f"))); err == nil {
		t.Error("a frame of 32 GB was read")
	}
}
