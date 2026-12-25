#!/usr/bin/perl
# =============================================================================
# sdr-server.pl - tiny static web server for the IC-R8600 SDR console.
#
# Why Perl: /usr/bin/perl ships with every macOS from Catalina (10.15) to Tahoe (26),
# while python3 needs the Command Line Tools on older systems. Core modules only.
#
#   perl sdr-server.pl <root-folder> [port=8765] [bind=127.0.0.1]
#
# - listens on 127.0.0.1 only (not reachable from the network) unless told otherwise
# - GET and HEAD, correct MIME types (JavaScript modules and AudioWorklets need text/javascript)
# - refuses paths outside the root, '..' and hidden files/folders (.run, .git, ...)
# - one process per connection (fork), 20 s timeout per request
# Exit codes: 0 normal, 2 bad arguments, 3 port could not be opened.
# =============================================================================
use strict;
use warnings;
use IO::Socket::INET;
use Socket qw(SOMAXCONN);
use POSIX qw(:sys_wait_h);
use Cwd qw(abs_path);

my ($root, $port, $bind) = @ARGV;
$root = '.' unless defined $root && length $root;
$port = 8765 unless defined $port && $port =~ /^\d+$/;
$bind = '127.0.0.1' unless defined $bind && length $bind;
my $real_root = abs_path($root);
if (!defined $real_root || !-d $real_root) { print STDERR "sdr-server: folder not found: $root\n"; exit 2; }
$real_root =~ s{/+$}{};

my %MIME = (
  html => 'text/html; charset=utf-8', htm => 'text/html; charset=utf-8',
  js => 'text/javascript; charset=utf-8', mjs => 'text/javascript; charset=utf-8',
  css => 'text/css; charset=utf-8', json => 'application/json', map => 'application/json',
  webmanifest => 'application/manifest+json',
  txt => 'text/plain; charset=utf-8', md => 'text/markdown; charset=utf-8', csv => 'text/csv; charset=utf-8',
  webp => 'image/webp', png => 'image/png', jpg => 'image/jpeg', jpeg => 'image/jpeg', gif => 'image/gif',
  svg => 'image/svg+xml', ico => 'image/x-icon', pdf => 'application/pdf', wasm => 'application/wasm',
  woff => 'font/woff', woff2 => 'font/woff2', wav => 'audio/wav', mp3 => 'audio/mpeg', zip => 'application/zip',
);

my $srv = IO::Socket::INET->new(LocalAddr => $bind, LocalPort => $port, Proto => 'tcp',
                                Listen => SOMAXCONN, ReuseAddr => 1);
if (!$srv) { print STDERR "sdr-server: cannot listen on $bind:$port ($!)\n"; exit 3; }

$SIG{CHLD} = sub { 1 while waitpid(-1, WNOHANG) > 0; };
$SIG{PIPE} = 'IGNORE';
my $stop = 0;
$SIG{TERM} = $SIG{INT} = $SIG{HUP} = sub { $stop = 1; close $srv if $srv; exit 0; };
$| = 1;
print "sdr-server: serving $real_root on http://$bind:$port/ (pid $$)\n";

while (!$stop) {
  my $c = $srv->accept;
  next unless $c;                          # interrupted by SIGCHLD
  my $pid = fork();
  if (!defined $pid) { serve($c); close $c; next; }    # fork failed: serve inline
  if ($pid == 0) { close $srv; serve($c); close $c; exit 0; }
  close $c;
}
exit 0;

sub reply {
  my ($c, $code, $text, $body, $extra) = @_;
  $body = "$code $text\n" unless defined $body;
  print $c "HTTP/1.0 $code $text\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: "
    . length($body) . "\r\nConnection: close\r\n" . ($extra || '') . "\r\n$body";
  return $code;
}

sub serve {
  my ($c) = @_;
  binmode $c;
  my ($method, $uri, $code) = ('-', '-', 0);
  eval {
    local $SIG{ALRM} = sub { die "timeout\n" };
    alarm 20;
    my $req = <$c>;
    die "empty\n" unless defined $req;
    while (my $h = <$c>) { last if $h =~ /^\r?\n$/; }
    alarm 0;
    ($method, $uri) = $req =~ m{^([A-Z]+)\s+(\S+)\s+HTTP/\d\.\d};
    if (!defined $method) { $code = reply($c, 400, 'Bad Request'); return; }
    if ($method ne 'GET' && $method ne 'HEAD') { $code = reply($c, 405, 'Method Not Allowed', undef, "Allow: GET, HEAD\r\n"); return; }
    my $path = $uri;
    $path =~ s/[?#].*//s;
    $path =~ s/%([0-9A-Fa-f]{2})/chr(hex($1))/ge;
    if ($path !~ m{^/} || $path =~ /[\0\\]/) { $code = reply($c, 400, 'Bad Request'); return; }
    my @parts;
    for my $p (split m{/}, $path) {
      next if $p eq '' || $p eq '.';
      if ($p =~ /^\./) { $code = reply($c, 403, 'Forbidden'); return; }     # '..', .run, .git, ...
      push @parts, $p;
    }
    my $file = join('/', $real_root, @parts);
    if (-d $file) {
      if ($path !~ m{/$}) { $code = reply($c, 301, 'Moved Permanently', '', "Location: $path/\r\n"); return; }
      $file .= '/index.html';
    }
    my $real = -e $file ? abs_path($file) : undef;
    if (!defined $real || !-f $real) { $code = reply($c, 404, 'Not Found'); return; }
    if ($real ne $real_root && index($real, "$real_root/") != 0) { $code = reply($c, 403, 'Forbidden'); return; }  # symlink escape
    my $fh;
    if (!open($fh, '<:raw', $real)) { $code = reply($c, 403, 'Forbidden'); return; }
    my ($ext) = $real =~ /\.([A-Za-z0-9]+)$/;
    my $type = $MIME{ lc($ext || '') } || 'application/octet-stream';
    my $size = -s $fh;
    print $c "HTTP/1.0 200 OK\r\nContent-Type: $type\r\nContent-Length: $size\r\n"
      . "Cache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n";
    if ($method eq 'GET') {
      my $buf;
      while (read($fh, $buf, 65536)) { last unless print $c $buf; }
    }
    close $fh;
    $code = 200;
  };
  alarm 0;
  printf "%s %s %s\n", $method, $uri, ($code || ($@ ? 'ERR ' . ($@ =~ s/\s+$//r) : '-'));
}
