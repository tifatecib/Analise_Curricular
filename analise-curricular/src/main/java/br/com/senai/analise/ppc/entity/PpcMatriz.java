package br.com.senai.analise.ppc.entity;

import java.util.ArrayList;
import java.util.List;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.Table;

@Entity
@Table(name = "PPC_MATRIZ")
public class PpcMatriz {
    @Id
    @Column(length = 120, nullable = false)
    private String id;

    @Column(nullable = false, length = 180)
    private String name;

    @Column(nullable = false)
    private Integer totalHours;

    @Column(length = 1000)
    private String subtitle;

    @OneToMany(mappedBy = "matriz", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @OrderColumn(name = "ORDEM")
    private List<PpcDisciplina> courses = new ArrayList<>();

    public void addCourse(PpcDisciplina course) {
        courses.add(course);
        course.setMatriz(this);
    }
    public void clearCourses() { courses.clear(); }
    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public Integer getTotalHours() { return totalHours; }
    public void setTotalHours(Integer totalHours) { this.totalHours = totalHours; }
    public String getSubtitle() { return subtitle; }
    public void setSubtitle(String subtitle) { this.subtitle = subtitle; }
    public List<PpcDisciplina> getCourses() { return courses; }
    public void setCourses(List<PpcDisciplina> courses) { this.courses = courses; }
}
