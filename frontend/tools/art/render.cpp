// Offline orthographic sprite renderer. Supersample in linear light with a directional
// sun, skylight visibility from a Fibonacci hemisphere, and emissive light spill.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <vector>
using namespace std;
struct Vec {
  float x, y, z;
  Vec operator+(Vec b) const { return {x + b.x, y + b.y, z + b.z}; }
  Vec operator-(Vec b) const { return {x - b.x, y - b.y, z - b.z}; }
  Vec operator*(float v) const { return {x * v, y * v, z * v}; }
  float dot(Vec b) const { return x * b.x + y * b.y + z * b.z; }
  Vec cross(Vec b) const { return {y * b.z - z * b.y, z * b.x - x * b.z, x * b.y - y * b.x}; }
  Vec norm() const { return *this * (1.f / sqrtf(max(1.e-20f, dot(*this)))); }
};
struct Tri {
  Vec a, b, c;
  float color;
};
struct Plane {
  Vec X, Y, Z;
  Plane(Vec dir) {
    Z = dir.norm();
    X = Vec{0, 0, 1}.cross(Z).norm();
    Y = X.cross(Z);
  }
  Vec project(Vec a) const { return {X.dot(a), Y.dot(a), Z.dot(a)}; }
};
struct Depth : Plane {
  int size;
  float scale, ox, oy;
  vector<float> z;
  vector<int> ids;
  Depth(Vec d, int n, float s, float x, float y, bool camera = false)
      : Plane(d), size(n), scale(s), ox(x), oy(y), z(n * n, -1000), ids(camera ? n * n : 0, -1) {}
  Vec at(Vec a) const {
    auto p = project(a);
    return {p.x * scale + ox, p.y * scale + oy, p.z};
  }
  Vec point(int x, int y, float d) const {
    return X * ((x - ox) / scale) + Y * ((y - oy) / scale) + Z * d;
  }
  void raster(const vector<Tri> &ts) {
    for (int i = 0; i < int(ts.size()); i++) {
      const auto &t = ts[i];
      Vec a = at(t.a), b = at(t.b), c = at(t.c);
      int x0 = max(0, int(ceilf(min({a.x, b.x, c.x})))),
          x1 = min(size - 1, int(max({a.x, b.x, c.x})));
      int y0 = max(0, int(ceilf(min({a.y, b.y, c.y})))),
          y1 = min(size - 1, int(max({a.y, b.y, c.y})));
      b = b - a;
      c = c - a;
      float k = b.x * c.y - c.x * b.y;
      if (fabsf(k) < 1.e-7f)
        continue;
      float u = c.y / k, v = -b.y / k;
      for (int y = y0; y <= y1; y++) {
        float U = (x0 - a.x) * u - (y - a.y) * c.x / k, V = (x0 - a.x) * v + (y - a.y) * b.x / k;
        for (int x = x0; x <= x1; x++, U += u, V += v) {
          if (U >= -.00001f && V >= -.00001f && U + V <= 1.00001f) {
            int j = y * size + x;
            float d = a.z + b.z * U + c.z * V;
            if (d > z[j]) {
              z[j] = d;
              if (!ids.empty())
                ids[j] = i;
            }
          }
        }
      }
    }
  }
  float visible(Vec a, float bias, bool shadow) const {
    Vec p = at(a);
    int x = int(p.x + .5f), y = int(p.y + .5f);
    if (x < 1 || x >= size - 1 || y < 1 || y >= size - 1)
      return 1;
    int i = y * size + x;
    if (shadow) {
      float k = 0;
      for (int j : {-size, 0, size})
        for (int l = -1; l <= 1; l++)
          k += z[i + j + l] < p.z + bias;
      return k / 9;
    }
    return z[i] < p.z + bias;
  }
};
float grain(int x, int y, int z) {
  uint32_t u = uint32_t(x) * 73856093u ^ uint32_t(y) * 19349663u ^ uint32_t(z) * 83492791u;
  u = (u ^ (u >> 16)) * 0x7feb352du;
  u = (u ^ (u >> 15)) * 0x846ca68bu;
  return ((u ^ (u >> 16)) & 65535) / 65535.f - .5f;
}
float sq(float a) { return a * a; }
float clip(float a) { return max(0.f, min(a, 1.f)); }
Vec color(int c) {
  return {sq((c >> 16 & 255) / 255.f), sq((c >> 8 & 255) / 255.f), sq((c & 255) / 255.f)};
}
unsigned char pack(float a) {
  return (unsigned char)(255 * sqrtf(clip(a > .81f ? .81f + .19f * (1 - expf((.81f - a) * 5.26f))
                                                   : a)) +
                         .5f);
}
struct Pixel {
  Vec c{};
  float a = 0;
  Vec emit{};
};
int main(int argc, char **argv) {
  int width = atoi(argv[1]), ss = atoi(argv[2]), n = width * ss, lights = atoi(argv[3]);
  bool ship = atoi(argv[4]);
  Vec camera = ship ? Vec{11, -13, 10} : Vec{7, -16, 9};
  Plane view(camera);
  float scale = 0, ox = 0, oy = 0;
  int count;
  while (fread(&count, 4, 1, stdin) == 1) {
    vector<Tri> ts(count);
    if (!count || fread(ts.data(), sizeof(Tri), count, stdin) != size_t(count))
      return 2;
    if (scale == 0) {
      float l = 1000, r = -1000, t = 1000, b = -1000;
      for (auto &tri : ts)
        for (auto p : {tri.a, tri.b, tri.c}) {
          Vec q = view.project(p);
          l = min(l, q.x);
          r = max(r, q.x);
          t = min(t, q.y);
          b = max(b, q.y);
        }
      scale = (n * float(atof(argv[5]))) / max(r - l, b - t);
      ox = n * .5f - (l + r) * scale * .5f;
      oy = ship ? n * .5f - (b + t) * scale * .5f : n * .96f - b * scale;
    }
    Depth cam(camera, n, scale, ox, oy, true);
    cam.raster(ts);
    vector<Vec> normals(count);
    for (int i = 0; i < count; i++) {
      auto &f = ts[i];
      Vec v = (f.b - f.a).cross(f.c - f.a).norm();
      normals[i] = v.dot(cam.Z) < 0 ? v * (-1) : v;
    }
    vector<Pixel> pixels(width * width);
    vector<Depth> sky;
    for (int j = 0; j < lights; j++) {
      float a = j * 2.399963f, h = (j + .5f) / lights, r = sqrtf(1 - h * h);
      sky.emplace_back(Vec{cosf(a) * r, sinf(a) * r, h}, 512, 24.f, 256, 256);
      sky.back().raster(ts);
    }
    Depth sun({-.62, -.82, 1.3}, 2048, 96, 1024, 1024);
    sun.raster(ts);
    Vec halfv = (sun.Z + cam.Z).norm();
    for (int y = 0; y < n; y++)
      for (int x = 0; x < n; x++) {
        int j = y * n + x, i = cam.ids[j];
        if (i < 0)
          continue;
        Vec N = normals[i], P = cam.point(x, y, cam.z[j]);
        int code = int(ts[i].color);
        auto &pix = pixels[(y / ss) * width + x / ss];
        pix.a++;
        Vec albedo = color(code);
        if (code & 0x1000000) {
          pix.emit = pix.emit + albedo;
          pix.c = pix.c + albedo * 1.65f;
          continue;
        }
        float total = .001f, lit = 0;
        Vec sample = P + N * .032f;
        for (auto &source : sky) {
          float d = N.dot(source.Z);
          if (d <= 0)
            continue;
          total += d;
          lit += d * source.visible(sample, .018f, false);
        }
        float ao = lit / total;
        float diffuse = max(0.f, N.dot(sun.Z));
        float vis = diffuse > 0 ? sun.visible(P + N * .018f, .012f, true) : 0;
        float key = diffuse * vis * 1.22f;
        float skyLight = (.08f + .42f * ao) * (.76f + .24f * N.z);
        float shine = powf(max(0.f, N.dot(halfv)), 32) * .65f * vis;
        float rim = powf(1 - clip(N.dot(cam.Z)), 3) * ao;
        float reflected = ao * max(0.f, N.x * .62f + N.y * .76f + N.z * .24f);
        // Cool bounce light off the sky, warm ground bounce on steel and in the undercarriage.
        float bounce = .1f * (1 - N.z) * (.25f + ao);
        Vec out = {albedo.x * (skyLight * .76f + key * 1.06f + bounce) + shine + rim * .115f +
                       reflected * .06f,
                   albedo.y * (skyLight * .94f + key * .94f + bounce * .54f) + shine * .92f +
                       rim * .16f + reflected * .123f,
                   albedo.z * (skyLight * 1.23f + key * .71f + bounce * .36f) + shine * .8f +
                       rim * .215f + reflected * .20f};
        // Soft edge catch on the sun-facing lip, oxidation along joints, fine paint grain.
        float light = 0, dark = 0;
        for (int k : {-ss, ss, -ss * n, ss * n}) {
          int q = j + k;
          if (q < 0 || q >= n * n || cam.ids[q] == i)
            continue;
          float depth = cam.z[q] - cam.z[j];
          if (cam.ids[q] >= 0 && fabsf(depth) < .14f && N.dot(normals[cam.ids[q]]) > .98f)
            continue;
          if (depth < -.016f)
            light = max(light, k < 0 ? .84f : .23f);
          if (depth > .028f && depth < .44f)
            dark = max(dark, .32f);
        }
        float dust = grain(int(P.x * 5), int(P.y * 5), int(P.z * 5));
        float grit = grain(int(P.x * 34), int(P.y * 34), int(P.z * 34));
        float shade = (.89f + .13f * ao - .22f * (1 - ao) - dark + .104f * dust + .275f * grit);
        out = out * shade + Vec{.27f, .207f, .135f} * (light * (.28f + ao) * (.38f + key));
        out.x *= 1.11f;
        out.y *= .988f;
        out.z *= .83f;
        pix.c = pix.c + out;
      }
    vector<unsigned char> data(width * width * 4);
    int radius = max(3, width / (ship ? 22 : 42));
    vector<Vec> bloom(width * width);
    for (int y = 0; y < width; y++)
      for (int x = 0; x < width; x++) {
        Vec e = pixels[y * width + x].emit;
        if (e.dot(e) == 0)
          continue;
        for (int Y = max(0, y - radius); Y <= min(width - 1, y + radius); Y++)
          for (int X = max(0, x - radius); X <= min(width - 1, x + radius); X++) {
            float w = expf(-4.f * (sq(x - X) + sq(y - Y)) / sq(radius)) / (ss * ss * sq(radius));
            bloom[Y * width + X] = bloom[Y * width + X] + e * w;
          }
      }
    for (int j = 0; j < width * width; j++) {
      auto p = pixels[j];
      if (!p.a) {
        if (ship) {
          auto m = bloom[j];
          float peak = max({m.x, m.y, m.z});
          if (peak > .004f) {
            data[j * 4] = pack(m.x / peak);
            data[j * 4 + 1] = pack(m.y / peak);
            data[j * 4 + 2] = pack(m.z / peak);
            data[j * 4 + 3] = int(clip(peak * 2.f) * 196);
          }
        }
        continue;
      }
      Vec c = p.c * (1 / p.a) + bloom[j] * .86f;
      data[j * 4] = pack(c.x);
      data[j * 4 + 1] = pack(c.y);
      data[j * 4 + 2] = pack(c.z);
      data[j * 4 + 3] = int(p.a * 255 / (ss * ss) + .5f);
    }
    fwrite(data.data(), 1, data.size(), stdout);
    fflush(stdout);
  }
}
