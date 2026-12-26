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
# - /log: GET says 'on' or 'off'; POST appends the page's event log to .run/console.log, only while the
#   file .run/log-on exists (sdr-console start log)
# - /stations: GET and POST the stations stored in the console, kept in .run/stations.json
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

my $LOG_MAX_BODY = 1_000_000;              # one POST (log or stations)
my $LOG_MAX_FILE = 5_000_000;              # then console.log becomes console.log.1

my $srv = IO::Socket::INET->new(LocalAddr => $bind, LocalPort => $port, Proto => 'tcp',
                                Listen => SOMAXCONN, ReuseAddr => 1);
if (!$srv) { print STDERR "sdr-server: cannot listen on $bind:$port ($!)\n"; exit 3; }

$SIG{CHLD} = sub { 1 while waitpid(-1, WNOHANG) > 0; };
$SIG{PIPE} = 'IGNORE';
my $stop = 0;
# in the background INT and HUP arrive ignored (nohup): keep that, or Ctrl+C in the sdr-console menu stops the server
for my $s (qw(TERM INT HUP)) {
  $SIG{$s} = sub { $stop = 1; close $srv if $srv; exit 0; } unless ($SIG{$s} || '') eq 'IGNORE';
}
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

# read the body before refusing it: closing with unread data resets the connection, and the browser never sees the answer
sub refuse {
  my ($c, $head, $code, $text, $extra) = @_;
  my $len = $head->{'content-length'} || '';
  my $left = $len =~ /^\d{1,9}$/ ? $len : 0;
  $left = 20 * $LOG_MAX_BODY if $left > 20 * $LOG_MAX_BODY;
  while ($left > 0) { my $n = read($c, my $buf, $left < 65536 ? $left : 65536); last unless $n; $left -= $n; }
  return reply($c, $code, $text, undef, $extra);
}

# The X-SDR-Log header keeps other web sites out: a browser refuses to send it to another origin.
sub log_request {
  my ($c, $method, $head) = @_;
  my $file = "$real_root/.run/console.log";
  my $on = -e "$real_root/.run/log-on";
  if ($method eq 'POST') {
    my $len = $head->{'content-length'} || '';
    return refuse($c, $head, 403, 'Forbidden') unless $head->{'x-sdr-log'};
    return refuse($c, $head, 413, 'Payload Too Large') unless $len =~ /^\d{1,9}$/ && $len <= $LOG_MAX_BODY;
    my ($body, $got) = ('', 0);
    while ($got < $len) { my $n = read($c, $body, $len - $got, $got); last unless $n; $got += $n; }
    return reply($c, 400, 'Bad Request') if $got != $len;
    if ($on) {
      $body =~ tr/\x00-\x08\x0b-\x1f\x7f//d;      # no terminal control codes in the log
      rename $file, "$file.1" if (-s $file || 0) > $LOG_MAX_FILE;
      my $fh;
      if (!open($fh, '>>:raw', $file) || !defined syswrite($fh, $body)) { return reply($c, 500, 'Cannot write the log'); }
      close $fh;
    }
  } elsif ($method ne 'GET') { return reply($c, 405, 'Method Not Allowed', undef, "Allow: GET, POST\r\n"); }
  return reply($c, 200, 'OK', $on ? "on\n" : "off\n", "Cache-Control: no-cache\r\n");
}

# the stations stored in the console: a JSON list, checked by the page when it reads it
sub stations_request {
  my ($c, $method, $head) = @_;
  my $file = "$real_root/.run/stations.json";
  my $fresh = "Cache-Control: no-cache\r\n";
  if ($method eq 'POST') {
    my $len = $head->{'content-length'} || '';
    return refuse($c, $head, 403, 'Forbidden') unless $head->{'x-sdr-stations'};
    return refuse($c, $head, 413, 'Payload Too Large') unless $len =~ /^\d{1,9}$/ && $len <= $LOG_MAX_BODY;
    my ($body, $got) = ('', 0);
    while ($got < $len) { my $n = read($c, $body, $len - $got, $got); last unless $n; $got += $n; }
    return reply($c, 400, 'Bad Request') if $got != $len || $body !~ /^\s*\[.*\]\s*$/s;
    mkdir "$real_root/.run";
    my $fh;
    if (!open($fh, '>:raw', "$file.$$") || !print($fh $body) || !close($fh) || !rename("$file.$$", $file)) {      # never half a file
      unlink "$file.$$"; return reply($c, 500, 'Cannot write the stations');
    }
    return reply($c, 200, 'OK', '[]', $fresh);
  }
  return reply($c, 405, 'Method Not Allowed', undef, "Allow: GET, POST\r\n") if $method ne 'GET';
  my $body = '[]';
  if (-e $file) {
    open(my $fh, '<:raw', $file) or return reply($c, 500, 'Cannot read the stations');
    local $/; $body = <$fh>; close $fh;
  }
  return reply($c, 200, 'OK', $body, $fresh);
}

sub serve {
  my ($c) = @_;
  binmode $c;
  my ($method, $uri, $code, $quiet) = ('-', '-', 0, 0);
  eval {
    local $SIG{ALRM} = sub { die "timeout\n" };
    alarm 20;
    my $req = <$c>;
    die "empty\n" unless defined $req;
    my %head;
    while (my $h = <$c>) { last if $h =~ /^\r?\n$/; $head{ lc $1 } = $2 if $h =~ /^([\w-]+):\s*(.*?)\s*$/; }
    ($method, $uri) = $req =~ m{^([A-Z]+)\s+(\S+)\s+HTTP/\d\.\d};
    if (!defined $method) { $code = reply($c, 400, 'Bad Request'); return; }
    if ($uri =~ m{^/log(?:\?|$)}) { $code = log_request($c, $method, \%head); $quiet = $code == 200; return; }
    if ($uri =~ m{^/stations(?:\?|$)}) { $code = stations_request($c, $method, \%head); return; }
    if ($method ne 'GET' && $method ne 'HEAD') { $code = refuse($c, \%head, 405, 'Method Not Allowed', "Allow: GET, HEAD\r\n"); return; }
    alarm 0;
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
  return if $quiet;                        # the page asks every few seconds
  printf "%s %s %s\n", $method, $uri, ($code || ($@ ? 'ERR ' . ($@ =~ s/\s+$//r) : '-'));
}
